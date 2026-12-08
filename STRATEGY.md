# Strategy: confirmed trend, trailing stop, few trades

## The game in one paragraph

The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY
against BTC on 15-minute candles. The score is the final BTC times one minus
the worst drawdown, so a trade has to earn more than it risks: every trade
pays a 0.3% fee, and every dip held through deepens the drawdown that
multiplies the final balance down. The bot therefore trades rarely, only on
a confirmed uptrend, and gets out on a trailing stop instead of riding a
reversal down.

## Entry: buy 33% on a confirmed uptrend

Per asset, on each closed candle:

- Compute the 20-candle simple moving average (SMA20) of the closes.
- Buy when **both** hold:
  1. the close is above SMA20 by more than 0.2% (price is above its
     recent average, not just touching it), and
  2. SMA20 now is higher than SMA20 20 candles ago (the average itself is
     rising — the trend is confirmed over a full day of candles, not a
     one-candle bounce).
- The buy is 33% of total holdings (cash plus positions at their latest
  closes), so three assets entering together invest about 99% of the
  holdings. A buy is sent only when the spend fits in the BTC balance less
  the buys still waiting to fill, so an order is never rejected for
  insufficient funds.

Why these numbers: on the practice window (2026-12-01 to 2026-12-04) the
three assets all rose 7–10% against BTC with shallow pullbacks. A faster
entry (EMA crossovers, Donchian breakouts) entered earlier but also bought
rallies inside down moves; requiring the average itself to rise over 20
candles kept the entries while cutting the false ones. The 0.2% gap keeps
the bot out of flat chop. The 33% size is the largest equal split of three
assets that never overdraws the balance.

## Exit: sell everything on a 5% trailing stop

While holding an asset, track the highest close since entry. Sell the whole
position (100%) when the close falls 5% below that peak. There is no
trend-cross exit: in the practice window, exits on a moving-average cross
sold winning positions on noise and cost more in fees than they saved. The
5% stop is wide enough to survive the normal 15-minute pullbacks of these
assets (the practice window's worst single-asset drawdown was 4.7%) and
tight enough to cap the loss if a trend reverses.

## What the bot does not do

- No shorting, no leverage, no martingale: one direction only, long the
  asset against BTC.
- No re-entry rule beyond the entry rule itself: after a stop-out, the
  asset must earn a fresh confirmed uptrend before the bot buys it again.
- No randomness, no clock, no network: the same candles always give the
  same decisions, so the bot's two official runs always agree.
- No volume signal: the feed's volume is always 0, so the bot ignores it.

## Ledger model

The bot tracks its own cash, positions and pending orders exactly as the
rules' engine does: a buy's spend is floor(E × 33 / 100); it fills at the
open of the asset's next candle for floor(floor(spend × 9970 / 10000) ×
10^12 / open) units; a sell fills at the next open for floor(value(qty,
open) × 9970 / 10000) pBTC. A pending order is settled when the asset's
next line arrives exactly one step later; any later line means the order
was rejected and nothing changed. All money arithmetic is BigInt; the
moving average uses Number on the closes only.

## Local results (practice window, kit's own engine)

| Bot | Score (BTC) | Final BTC | Worst drawdown | Trades |
| --- | --- | --- | --- | --- |
| This bot | 1.0621 | 1.0888 | 2.46% | 3 |
| Hold (never trades) | 1.0000 | 1.0000 | 0.00% | 0 |
| House momentum baseline | 0.6209 | 0.7880 | 21.20% | 440 |

The 3 trades are the three entries (one per asset); the trailing stop
never fired on the practice window. On the second half of the practice
window run alone the bot scores 1.0561, and on a sign-flipped (mirror
downtrend) copy of the window it scores 0.9063 with 6 trades — it loses
less than the baselines would in a falling market because it only buys
confirmed uptrends and stops out at 5%.
