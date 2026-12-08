# BTC Ledger Bot

A trading bot for make.fun's **BTC Ledger: Trade 14 Assets, Keep the Most
BTC** bounty ($50, free entry, deadline 2026-12-11 12:00 UTC). It starts
with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on
15-minute candles. (The brief says 14 assets, but make.fun only records
four of them, so the bot trades the three non-BTC assets.)

## How it decides

See [STRATEGY.md](STRATEGY.md). In short: buy 33% of total holdings when
an asset's close is above its rising 20-candle moving average (a confirmed
uptrend), sell everything on a 5% trailing stop, otherwise hold. It trades
rarely — 3 trades on the practice window — because each trade costs 0.3%
and the score multiplies the final BTC by one minus the worst drawdown.

## Practice-window result (kit's own engine)

- **Score: 1.0621 BTC** (final 1.0888 BTC, worst drawdown 2.46%, 3 trades,
  0 rejected orders)
- House momentum baseline: 0.6209 BTC, 440 trades
- Hold (never trades): 1.0000 BTC, 0 trades

## Files

- `main.ts` — the bot (Node 22, no dependencies, reads JSON candle lines
  on stdin, writes one JSON decision per line on stdout)
- `STRATEGY.md` — how the bot decides, and the local results
- `LICENSE` — MIT

## Attribution

The strategy uses standard public-domain indicator ideas (moving-average
trend confirmation, trailing stops) and the line protocol documented in the
competition kit. The code was written fresh for this entry; no
open-source trading bot was used as a base — generic exchange bots do not
fit this harness's one-decision-per-line stdin/stdout protocol, and the
kit's own baselines (`hold`, `momentum`) are only the null and momentum
references the kit ships.
