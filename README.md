# BTC Scalp Bot

[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/zeromix555/btc-race-4h-20261129-1500-entry/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/zeromix555/btc-race-4h-20261129-1500-entry/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

Entry for the [BTC scalp race bounty](https://make.fun/bounty/btc-race-4h-20261129-1500):
race a trading bot live for 4 hours on 1-minute cbBTC/USDC bars.

## Strategy

A gated step-momentum scalper (`main.ts`, Node 22, erasable TypeScript,
`agent-fun/bars-replay/v1`). One-minute BTC barely moves (about 5.7 bps of
standard deviation per bar on the dev window) while a full-size round trip
costs roughly 40 bps in fee, slippage and pool impact, so the bot never
trades at full size on a weak signal. Instead it holds a *target weight*
that steps up or down by 11% of equity whenever the 8-bar momentum is
strong, and it only steps up while the slower 60-bar trend is not in a
sharp fall:

- **Step up:** 8-bar return >= +12 bps AND 60-bar return > -35 bps
  → target += 11% (max 100%).
- **Step down:** 8-bar return <= -15 bps → target -= 11% (min 0%).
- Otherwise the target is unchanged and the bot sends no order.
- At most one order per bar, moving the position toward target × equity;
  a buy spends at least the harness minimum notional, a sell is at least
  that unless it empties the position. `max_slippage_bps` is 100 (1%).

Small steps keep every fill cheap (a $100–$200 fill pays only ~15 bps a
round trip), the slow-trend gate keeps the bot out of steep down-drafts,
and the frequent small steps give it the trade count the race guardrails
ask for (20+ trades over 240 bars).

## Local dev grade

Graded with the kit's own command on the frozen 24h dev window
(1,440 one-minute bars):

```
node cli/makefun.mjs grade-local --kit . --bot . --driver process
```

- **Net PnL: +$7.01** (dev gate: > $0 — passes)
- Trades: 112, maximum drawdown: 0.98%, fees: $5.42
- Deterministic: the two graded runs produced byte-identical action logs.

## Layout

- `main.ts` — the bot (entrypoint, run as `node /bot/main.ts`).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts` protocol shim.
- `LICENSE` — MIT.

## Bounty

[BTC scalp race on 1-minute bars — make.fun](https://make.fun/bounty/btc-race-4h-20261129-1500)
