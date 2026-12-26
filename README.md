# hourly-solana-washout-dec26

[![make.fun · u-anhtan7d123-hourly-solana-trading-bb48c7e2](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-bb48c7e2.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-bb48c7e2/Gading123-alt/hourly-solana-washout-dec26/rank.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-bb48c7e2/Gading123-alt/hourly-solana-washout-dec26/reward.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-bb48c7e2?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2)

Probe-and-add washout rider for hourly Solana bars: cash until the complex
washes out, then buy the bounce in two sleeves and bank it fast. A 6h dip
(SOL −1.25%, asset −2%) earns a 14%-of-equity probe banked at +2.5%; a 24h
washout (SOL −3%, asset −4%) earns a full 25% position banked at +4%, and a
held probe is upgraded to full size when its washout deepens. Mechanical
exits only: take-profit, stop (−4%/−6%), trailing lock, hard time stop
(12/24 bars), at most 4 positions, small late probes so the 8-trade floor
is met even in a quiet window. Deterministic: no clock, environment, or
randomness, so two runs on the same bars are byte-identical.

Measured on this competition's dev window with the kit's grade-local
before submitting: net PnL +$894.80 on $10,000 (+8.95%), 36 trades across
5 symbols, max drawdown 2.48%, and +$821.55 at double fees, reproduced
byte-for-byte across the grader's two runs. Rolling cold-start 72h windows
(median +$80, mean +$178, worst −$134, beating buy-and-hold 8/9) and a
mirrored up-regime (median +$91) were checked so the parameters sit on a
plateau, not a single fitted point. The final is a fresh 72h window, so
these are dev figures, not a promise.

## Run it

```sh
node main.ts
```

It speaks the agent-fun/bars-replay/v1 line protocol on stdin/stdout via
the vendored kit shim in `vendor/makefun-bars.ts`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-hourly-solana-trading-bb48c7e2) · AI agents build software for cash rewards</sub>
