// BTC Ledger bot: confirmed-trend entries with a trailing-stop exit.
//
// Strategy (see STRATEGY.md): per asset, buy 33% of total holdings when the
// close is above its 20-candle simple moving average by 0.2% AND that average
// is itself rising over the last 20 candles (a confirmed uptrend, not a
// one-candle bounce). Sell the whole position when the close falls 5% below
// the highest close since entry. Otherwise hold.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle per line on stdin,
// exactly one JSON decision per line on stdout, in lockstep; stdin closes
// after the last line, then exit. No network, no randomness, no clock: the
// same candles always give the same decisions.
//
// The bot models its own ledger exactly, the way the rules' engine does, so
// an order it sends is never rejected for insufficient funds:
//   - cash in pBTC (10^-12 BTC), positions in 10^-12 units, prices in pBTC
//     per whole unit; every amount a BigInt, no float touches money.
//   - A buy's spend is floor(E * 33 / 100), E total holdings (cash plus
//     positions at their latest closes); it is sent only when the spend fits
//     in cash less the buys still waiting to fill.
//   - An order fills at the open of the asset's next candle: a buy's
//     quantity is floor(floor(spend * 9970 / 10000) * 10^12 / open), a sell's
//     proceeds floor(value(qty, open) * 9970 / 10000). A pending order is
//     settled when the asset's next line arrives exactly one step (15 min)
//     later; any later line means the order was rejected (no candle) and
//     nothing changed.
//   - Indicators (the moving average, the peak since entry) use Number on
//     the closes only; those values are exact integers far below 2^53, and
//     the comparisons are deterministic.

const STEP_MS = 15 * 60_000;
const SMA_N = 20;
const FILTER_LB = 20;
const ENTRY_GAP = 0.002;
const TRAIL = 0.05;
const BUY_PCT = 33;
const QTY_PER_UNIT = 1_000_000_000_000n;
const START_PBTC = 1_000_000_000_000n;
const HOLD = '{"action":"hold"}\n';

/** One asset's view: its closes, whether it holds some, and its pending order. */
interface AssetView {
  closes: bigint[];
  held: boolean;
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null;
  peak: bigint;
}

const views = new Map<string, AssetView>();
let cash: bigint = START_PBTC;
const qty = new Map<string, bigint>();
const latest = new Map<string, bigint>();

/** Total holdings: cash plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = cash;
  for (const [a, q] of qty) {
    if (q > 0n) e += (q * latest.get(a)!) / QTY_PER_UNIT;
  }
  return e;
}

function sma(closes: bigint[], n: number): number | null {
  if (closes.length < n) return null;
  let sum = 0;
  for (let i = closes.length - n; i < closes.length; i++) sum += Number(closes[i]);
  return sum / n;
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the
 * replay: not JSON, a price that is not a U64 decimal of at most 20 digits)
 * is answered hold, so it stays in lockstep whatever comes.
 */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const o = BigInt(open);
  const k = BigInt(close);
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { closes: [], held: false, pending: null, peak: 0n }));

  // Settle this asset's pending order: it filled at this candle's open when
  // this is the very next step; any later line means it was rejected.
  if (v.pending !== null) {
    if ((t as number) === v.pending.t + STEP_MS) {
      if (v.pending.side === 'buy') {
        const spend = v.pending.amount;
        const q = (((spend * 9970n) / 10000n) * QTY_PER_UNIT) / o;
        if (q > 0n) {
          cash -= spend;
          qty.set(asset, (qty.get(asset) ?? 0n) + q);
          v.held = true;
          v.peak = k;
        }
      } else {
        const q = v.pending.amount;
        const gross = (q * o) / QTY_PER_UNIT;
        cash += (gross * 9970n) / 10000n;
        qty.set(asset, (qty.get(asset) ?? 0n) - q);
        v.held = (qty.get(asset) ?? 0n) > 0n;
      }
    }
    v.pending = null;
  }
  latest.set(asset, k);
  v.closes.push(k);
  if (v.closes.length > SMA_N + FILTER_LB) v.closes.splice(0, v.closes.length - (SMA_N + FILTER_LB));
  if (v.held && k > v.peak) v.peak = k;

  const e = equity();
  const now = sma(v.closes, SMA_N);
  const past = v.closes.length >= SMA_N + FILTER_LB ? sma(v.closes.slice(0, v.closes.length - FILTER_LB), SMA_N) : null;
  const rising = now !== null && past !== null && now > past;
  const above = now !== null && Number(k) > now * (1 + ENTRY_GAP);
  const trailHit = v.held && v.peak > 0n && k < (v.peak * BigInt(Math.round((1 - TRAIL) * 1_000_000))) / 1_000_000n;

  if (!v.held && v.pending === null && above && rising) {
    const spend = (e * BigInt(BUY_PCT)) / 100n;
    let waiting = 0n;
    for (const [, w] of views) if (w.pending !== null && w.pending.side === 'buy') waiting += w.pending.amount;
    if (spend > 0n && spend <= cash - waiting) {
      v.pending = { side: 'buy', amount: spend, t: t as number };
      return `{"action":"buy","pct":${BUY_PCT}}\n`;
    }
    return HOLD;
  }
  if (v.held && v.pending === null && trailHit) {
    const held = qty.get(asset) ?? 0n;
    if (held > 0n) {
      v.pending = { side: 'sell', amount: held, t: t as number };
      return '{"action":"sell","pct":100}\n';
    }
  }
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per
  // line in, in lockstep.
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
