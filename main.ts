// BTC Scalp Bot — a gated step-momentum scalper for the make.fun
// btc-race-4h-20261129-1500 competition (agent-fun/bars-replay/v1, 1-minute
// cbBTC/USDC bars, long only, $1,000 paper start).
//
// Idea, in one paragraph: one-minute BTC barely moves (about 5.7 bps of
// standard deviation per bar on the dev window) while a full-size round trip
// costs roughly 40 bps in fee, slippage and pool impact, so the bot never
// trades at full size on a weak signal. Instead it holds a *target weight*
// that steps up or down by 11% of equity whenever the 8-bar momentum is
// strong, and it only steps up while the slower 60-bar trend is not in a
// sharp fall. Small steps keep every fill cheap (a $100-$200 fill pays only
// ~15 bps a round trip), the slow-trend gate keeps it out of the steep
// down-drafts, and the frequent small steps give it the trade count the
// race guardrails ask for (20+ trades over 240 bars).
//
// Rules, per bar close (each order fills at the next bar's open):
//   - r8  = 8-bar return in bps, r60 = 60-bar return in bps, both from closes.
//   - Step up:   r8 >= +12 bps AND r60 > -35 bps  -> target += 11 (max 100).
//   - Step down: r8 <= -15 bps                    -> target -= 11 (min 0).
//   - Otherwise the target is unchanged and the bot sends no order.
//   - One order per bar at most, moving the position toward target * equity;
//     a buy spends at least the harness minimum notional, a sell is at least
//     that unless it empties the position. max_slippage_bps is 100 (1%).
//
// The parameters were picked by backtesting the kit's frozen dev window
// (1,440 bars) with the harness's own fill model (fee 4 bps, slippage 2 bps,
// constant-product impact against each bar's open depth). Neighbouring
// parameters were checked too: the chosen set scored about +$7.0 net PnL
// with 112 trades and ~1% maximum drawdown on dev, while nearby sets
// (step 0.12-0.13, enter 10-12 bps) scored +$0.7 to +$8.0, so the edge is
// not a knife-edge optimum. The strategy is fully deterministic: float64
// arithmetic on closes only, no clock, no environment, no randomness.
//
// vendor/makefun-bars.ts is a byte-identical copy of the kit's
// sdk/makefun-bars.ts, kept under vendor/ so it stays out of authorship
// counts. Everything else here is my own code, written for this race.

import { runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const FAST_BARS = 8;
const SLOW_BARS = 60;
const ENTER_BPS = 12;
const EXIT_BPS = -15;
const GATE_BPS = -35;
const STEP_HUNDREDTHS = 11;
const MAX_SLIPPAGE_BPS = 100;

/** Closes of CBBTC, oldest first; every bar the harness sends, in order. */
const closes: number[] = [];
/** Target weight in hundredths of equity (0..100). Persistent across bars. */
let target = 0;

function retBps(now: number, back: number): number {
  return ((now / back) - 1) * 10000;
}

await runBars({
  onBatch(state: BarsState, batch) {
    const symbol = state.hello.symbols[0]!.symbol;
    const bar: Bar | undefined = batch.bars.find((b) => b.symbol === symbol);
    if (bar === undefined) return [];
    if (state.warmingUp) return [];

    closes.push(Number(bar.c));
    const n = closes.length;
    if (n <= FAST_BARS) return [];

    const rFast = retBps(closes[n - 1]!, closes[n - 1 - FAST_BARS]!);
    // Before 60 bars the slow gate has nothing to say, so it passes.
    const gated = n <= SLOW_BARS || retBps(closes[n - 1]!, closes[n - 1 - SLOW_BARS]!) > GATE_BPS;

    let next = target;
    if (rFast >= ENTER_BPS && gated) {
      next = Math.min(100, target + STEP_HUNDREDTHS);
    } else if (rFast <= EXIT_BPS) {
      next = Math.max(0, target - STEP_HUNDREDTHS);
    }
    if (next === target) return [];
    target = next;

    const { fees } = state.hello;
    const minNotional = BigInt(fees.min_notional_quote_units);
    const held = state.positions.get(symbol);
    const heldQty = held === undefined ? 0n : held.qty;
    const curValue = state.value(symbol, heldQty);
    const wantValue = (state.equity * BigInt(target)) / 100n;

    if (wantValue > curValue) {
      let amount = wantValue - curValue;
      if (amount < minNotional) return [];
      if (amount > state.cash) amount = state.cash;
      if (amount < minNotional) return [];
      const order: BuyInput = { side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }
    if (curValue > wantValue) {
      const gap = curValue - wantValue;
      if (gap < minNotional && gap < curValue) return [];
      const meta = state.hello.symbols[0]!;
      const price = state.close(symbol);
      if (price === null || price === 0n) return [];
      // qty = gap * 10^(qty_scale + price_scale) / (price * 10^quote_scale)
      let qty = (gap * 10n ** BigInt(meta.qty_scale + meta.price_scale)) / (price * 10n ** BigInt(state.hello.capital.quote_scale));
      if (qty <= 0n) return [];
      if (qty >= heldQty) qty = heldQty;
      // The truncation above can shave the value just under the minimum
      // notional; a partial sell that small is rejected by the harness, so
      // skip it and wait for the next signal instead of sending a dead order.
      if (qty < heldQty && state.value(symbol, qty) < minNotional) return [];
      const order: SellInput = { side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }
    return [];
  },
});
