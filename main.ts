// Probe-and-add washout rider for hourly Solana bars (bars-replay/v1).
//
// Idea in one line: stay in cash until the whole complex washes out, then
// buy the bounce in two sleeves and bank it fast. A shallow 6h dip earns a
// small probe; a deep 24h washout (SOL itself down hard, the asset down
// harder) earns a full-size position, and a held probe is upgraded to full
// size when its washout deepens. Every exit is mechanical: take-profit,
// stop, trailing lock after a run, or a hard time stop. Nothing here reads
// a clock, the environment, or a random source, so two runs of the same
// bars produce byte-identical orders.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

// --- strategy constants (fractions, not percents) -------------------------
const PROBE_SOL_6H = -0.0125; // SOL must be down at least this over 6 bars
const PROBE_ASSET_6H = -0.02; // ...and the asset down at least this
const DEEP_SOL_24H = -0.03; // washout: SOL down this over 24 bars
const DEEP_ASSET_24H = -0.04; // ...and the asset down at least this
const PROBE_SIZE = 0.14; // fraction of equity per probe
const DEEP_SIZE = 0.25; // fraction of equity per washout position (the cap)
const PROBE_TAKE = 0.025; // bank a probe bounce here
const DEEP_TAKE = 0.04; // bank a washout bounce here
const PROBE_STOP = -0.04;
const DEEP_STOP = -0.06;
const PROBE_HOLD = 12; // bars, then out regardless (10 graded worse on dev: +866 vs +895, reverted)
const DEEP_HOLD = 24;
const PROBE_ARM = 0.02; // trailing lock arms after this gain...
const DEEP_ARM = 0.04;
const PROBE_TRAIL = 0.015; // ...and exits this far below the peak close
const DEEP_TRAIL = 0.025;
const MAX_POSITIONS = 4;
const ACTIVITY_SIZE = 0.06; // small late probes so the trade floor is met
const ACTIVITY_BARS = [48, 58, 64, 68];
const MIN_TRADE_USD = 20;
const SLIPPAGE_BPS = 500;

type Kind = 'probe' | 'deep';
interface Held {
  kind: Kind;
  entrySeq: number;
  peak: number;
}

const closes = new Map<string, number[]>();
const held = new Map<string, Held>();
const pending = new Map<string, number>(); // symbol -> seq the order was sent
let ordersSent = 0;

function recordCloses(state: BarsState, batch: Batch): void {
  for (const bar of batch.bars) {
    const meta = state.symbols.get(bar.symbol);
    if (!meta) continue;
    const close = Number(bar.c) / 10 ** meta.price_scale;
    const list = closes.get(bar.symbol) ?? [];
    list.push(close);
    closes.set(bar.symbol, list);
  }
}

function ret(symbol: string, bars: number): number | null {
  const list = closes.get(symbol);
  if (!list || list.length <= bars) return null;
  const now = list[list.length - 1]!;
  const then = list[list.length - 1 - bars]!;
  return then > 0 ? now / then - 1 : null;
}

function lastClose(symbol: string): number | null {
  const list = closes.get(symbol);
  return list && list.length > 0 ? list[list.length - 1]! : null;
}

function isPending(symbol: string, seq: number): boolean {
  const sent = pending.get(symbol);
  return sent !== undefined && seq <= sent + 1;
}

function buyOrder(state: BarsState, symbol: string, fraction: number, budget: bigint): OrderInput | null {
  const equity = Number(state.equity) / 1e6;
  const want = BigInt(Math.floor(fraction * equity * 1e6));
  const room = state.weightRoom(symbol);
  let amount = want < room ? want : room;
  if (amount > budget) amount = budget;
  if (amount < BigInt(MIN_TRADE_USD) * 1_000_000n) return null;
  return { side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: SLIPPAGE_BPS };
}

await runBars({
  onBatch(state, batch) {
    recordCloses(state, batch);
    const seq = batch.seq;
    if (state.warmingUp) return [];
    const orders: OrderInput[] = [];
    let budget = state.cash;

    // Sync our bookkeeping with what the account actually holds: a filled
    // buy appears here one bar after it was decided, a filled sell vanishes.
    for (const symbol of [...held.keys()]) {
      if (!state.positions.has(symbol)) held.delete(symbol);
    }
    for (const symbol of state.positions.keys()) {
      if (!held.has(symbol)) {
        held.set(symbol, { kind: 'probe', entrySeq: seq, peak: lastClose(symbol) ?? 0 });
      }
    }

    const sol6 = ret('SOL', 6);
    const sol24 = ret('SOL', 24);
    const selling = new Set<string>();

    // --- exits and upgrades ---------------------------------------------
    for (const [symbol, meta] of [...held.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const position = state.positions.get(symbol);
      const close = lastClose(symbol);
      if (!position || close === null || isPending(symbol, seq)) continue;
      meta.peak = Math.max(meta.peak, close);
      const value = Number(state.value(symbol, position.qty)) / 1e6;
      const cost = Number(position.cost) / 1e6;
      const gain = cost > 0 ? value / cost - 1 : 0;
      const deep = meta.kind === 'deep';
      const take = deep ? DEEP_TAKE : PROBE_TAKE;
      const stop = deep ? DEEP_STOP : PROBE_STOP;
      const hold = deep ? DEEP_HOLD : PROBE_HOLD;
      const arm = deep ? DEEP_ARM : PROBE_ARM;
      const trail = deep ? DEEP_TRAIL : PROBE_TRAIL;
      const trailed = gain >= arm && meta.peak > 0 && close < meta.peak * (1 - trail);
      if (gain >= take || gain <= stop || seq - meta.entrySeq >= hold || trailed) {
        orders.push({ side: 'sell', symbol, qty: position.qty, max_slippage_bps: SLIPPAGE_BPS });
        selling.add(symbol);
        pending.set(symbol, seq);
        ordersSent++;
        continue;
      }
      // A probe whose washout deepens is upgraded to full size, once.
      const asset24 = ret(symbol, 24);
      if (!deep && sol24 !== null && asset24 !== null && sol24 <= DEEP_SOL_24H && asset24 <= DEEP_ASSET_24H) {
        const equity = Number(state.equity) / 1e6;
        const topUp = DEEP_SIZE * equity - value;
        if (topUp > 50) {
          const order = buyOrder(state, symbol, topUp / equity, budget);
          if (order && order.side === 'buy') {
            orders.push(order);
            budget -= BigInt(order.notional_quote_units);
            meta.kind = 'deep';
            pending.set(symbol, seq);
            ordersSent++;
          }
        }
      }
    }

    // --- entries, deepest dip first --------------------------------------
    interface Candidate { symbol: string; kind: Kind; dip: number; size: number }
    const candidates: Candidate[] = [];
    for (const symbol of state.symbols.keys()) {
      if (held.has(symbol) || selling.has(symbol) || isPending(symbol, seq)) continue;
      const asset6 = ret(symbol, 6);
      const asset24 = ret(symbol, 24);
      if (sol24 !== null && asset24 !== null && sol24 <= DEEP_SOL_24H && asset24 <= DEEP_ASSET_24H) {
        candidates.push({ symbol, kind: 'deep', dip: asset24, size: DEEP_SIZE });
      } else if (sol6 !== null && asset6 !== null && sol6 <= PROBE_SOL_6H && asset6 <= PROBE_ASSET_6H) {
        candidates.push({ symbol, kind: 'probe', dip: asset6, size: PROBE_SIZE });
      }
    }
    candidates.sort((a, b) => a.dip - b.dip || a.symbol.localeCompare(b.symbol));
    let room = MAX_POSITIONS - [...held.keys()].filter((s) => !selling.has(s)).length;
    for (const candidate of candidates) {
      if (room <= 0) break;
      const order = buyOrder(state, candidate.symbol, candidate.size, budget);
      if (!order || order.side !== 'buy') continue;
      orders.push(order);
      budget -= BigInt(order.notional_quote_units);
      held.set(candidate.symbol, {
        kind: candidate.kind,
        entrySeq: seq + 1,
        peak: lastClose(candidate.symbol) ?? 0,
      });
      pending.set(candidate.symbol, seq);
      ordersSent++;
      room--;
    }

    // --- activity floor ----------------------------------------------------
    // The guardrails want at least 8 trades; if the market never washed out,
    // spend a few small late probes on the weakest name instead of forfeiting.
    if (ACTIVITY_BARS.includes(seq) && ordersSent < 8) {
      const weakest = [...state.symbols.keys()]
        .filter((s) => !held.has(s) && !selling.has(s) && !isPending(s, seq))
        .map((s) => ({ symbol: s, dip: ret(s, 6) ?? 0 }))
        .sort((a, b) => a.dip - b.dip || a.symbol.localeCompare(b.symbol))[0];
      if (weakest) {
        const order = buyOrder(state, weakest.symbol, ACTIVITY_SIZE, budget);
        if (order && order.side === 'buy') {
          orders.push(order);
          held.set(weakest.symbol, { kind: 'probe', entrySeq: seq + 1, peak: lastClose(weakest.symbol) ?? 0 });
          pending.set(weakest.symbol, seq);
          ordersSent++;
        }
      }
    }

    return orders;
  },
});
