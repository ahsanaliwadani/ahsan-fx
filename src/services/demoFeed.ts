import { Candle, PairDefinition, Timeframe } from '../types/trading';
import { aggregateCandles } from '../engine/indicators';

function seededHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number) {
  let s = seed || 123456789;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function timeframeSeconds(tf: Timeframe): number {
  if (tf === '5s') return 5;
  if (tf === '30s') return 30;
  if (tf === '5m') return 300;
  if (tf === '15m') return 900;
  return 60;
}

export function effectiveNearCloseSeconds(tf: Timeframe, configuredSec: number): number {
  if (tf === '5s') return 2;
  if (tf === '30s') return 6;
  return Math.max(10, Math.min(15, configuredSec));
}

/**
 * Derives realistic sub-minute bars (5s or 30s) strictly bounded inside each parent 1m candle's
 * real [open, high, low, close] envelope so turbo 5s/30s indicators reflect actual live 1m structure
 * without wasting API quota.
 */
export function deriveSubMinuteFrom1mCandles(
  candles1m: Candle[],
  subTfSec: 5 | 30,
  pair: PairDefinition,
  maxBars = 1000,
  maxTimeSec = Math.floor(Date.now() / 1000)
): Candle[] {
  if (candles1m.length === 0) return [];
  const subsPerMin = Math.floor(60 / subTfSec);
  const barsNeeded1m = Math.ceil(maxBars / subsPerMin) + 2;
  const source1m = candles1m.slice(-barsNeeded1m);
  const out: Candle[] = [];
  const round = (v: number) => Number(v.toFixed(pair.digits));
  const maxSubBucket = Math.floor(maxTimeSec / subTfSec) * subTfSec;

  for (let barIdx = 0; barIdx < source1m.length; barIdx++) {
    const bar = source1m[barIdx];
    const isLastBar = barIdx === source1m.length - 1;
    const isBull = bar.close >= bar.open;
    const minSpan = Math.max(bar.high - bar.low, pair.basePrice * pair.volatility * 0.05);

    const firstTurnIdx = Math.max(0, Math.floor(subsPerMin * 0.25));
    const secondTurnIdx = Math.max(firstTurnIdx + 1, Math.floor(subsPerMin * 0.75));
    const firstExtreme = isBull ? bar.low : bar.high;
    const secondExtreme = isBull ? bar.high : bar.low;

    const waypoints = new Array<number>(subsPerMin + 1);
    waypoints[0] = bar.open;
    for (let s = 1; s <= subsPerMin; s++) {
      if (s <= firstTurnIdx) {
        const t = firstTurnIdx > 0 ? s / firstTurnIdx : 1;
        waypoints[s] = bar.open + (firstExtreme - bar.open) * t;
      } else if (s <= secondTurnIdx) {
        const t = (s - firstTurnIdx) / Math.max(1, secondTurnIdx - firstTurnIdx);
        waypoints[s] = firstExtreme + (secondExtreme - firstExtreme) * t;
      } else {
        const t = (s - secondTurnIdx) / Math.max(1, subsPerMin - secondTurnIdx);
        waypoints[s] = secondExtreme + (bar.close - secondExtreme) * t;
      }
    }
    waypoints[subsPerMin] = bar.close;

    let prevClose = bar.open;
    for (let s = 0; s < subsPerMin; s++) {
      const subTime = bar.time + s * subTfSec;
      if (isLastBar && subTime > maxSubBucket) {
        break;
      }
      const nextSubTime = bar.time + (s + 1) * subTfSec;
      const isCurrentLiveSub = isLastBar && nextSubTime > maxSubBucket;
      const targetClose = isCurrentLiveSub
        ? bar.close
        : Math.min(bar.high, Math.max(bar.low, waypoints[s + 1]));
      const wickPad = minSpan * 0.04;
      const high = Math.min(
        bar.high,
        s === (isBull ? secondTurnIdx - 1 : firstTurnIdx - 1)
          ? bar.high
          : Math.max(prevClose, targetClose) + wickPad
      );
      const low = Math.max(
        bar.low,
        s === (isBull ? firstTurnIdx - 1 : secondTurnIdx - 1)
          ? bar.low
          : Math.min(prevClose, targetClose) - wickPad
      );

      out.push({
        time: subTime,
        open: round(prevClose),
        high: round(Math.max(high, prevClose, targetClose)),
        low: round(Math.min(low, prevClose, targetClose)),
        close: round(targetClose),
        volume: Number((Math.max(1, bar.volume) / subsPerMin).toFixed(2)),
      });
      prevClose = targetClose;
    }
  }

  return out.slice(-maxBars);
}

/**
 * Generates realistic multi-regime candle series for Demo Mode or when a Forex API key is not configured.
 */
export function generateDemoCandles(
  pair: PairDefinition,
  timeframe: Timeframe,
  count = 1000,
  nowMs = Date.now()
): Candle[] {
  const tfSec = timeframeSeconds(timeframe);
  const nowSec = Math.floor(nowMs / 1000);
  const currentBucket = Math.floor(nowSec / tfSec) * tfSec;
  const startBucket = currentBucket - (count - 1) * tfSec;

  const seed = seededHash(`${pair.id}:${timeframe}:v3`);
  const rand = createRng(seed);

  const scale =
    timeframe === '5s'
      ? 0.29
      : timeframe === '30s'
        ? 0.71
        : timeframe === '1m'
          ? 1
          : timeframe === '5m'
            ? 1.9
            : 3.1;
  const stepVol = pair.volatility * scale;
  let price = pair.basePrice;

  let regimeDrift = 0;
  let regimeRemaining = 0;
  const candles: Candle[] = [];

  for (let i = 0; i < count; i++) {
    if (regimeRemaining <= 0) {
      const r = rand();
      regimeRemaining = Math.floor(28 + rand() * 52);
      if (r < 0.42) regimeDrift = stepVol * (0.34 + rand() * 0.30);
      else if (r < 0.84) regimeDrift = -stepVol * (0.34 + rand() * 0.30);
      else regimeDrift = 0;
    }
    regimeRemaining--;

    const noise = (rand() - 0.5) * 2 * stepVol;
    const meanPull = ((pair.basePrice - price) / pair.basePrice) * 0.015;
    const open = price;
    const deltaPct = regimeDrift + noise + meanPull;
    const close = Math.max(pair.basePrice * 0.65, open * (1 + deltaPct));

    const bodySize = Math.abs(close - open);
    const wickUp = (0.15 + rand() * 0.85) * Math.max(bodySize * 0.8, open * stepVol * 0.45);
    const wickDown = (0.15 + rand() * 0.85) * Math.max(bodySize * 0.8, open * stepVol * 0.45);
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    const volume = Number((80 + rand() * 420 + (Math.abs(deltaPct) / stepVol) * 140).toFixed(2));

    const round = (v: number) => Number(v.toFixed(pair.digits));
    candles.push({
      time: startBucket + i * tfSec,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume,
    });
    price = close;
  }

  return candles;
}

export function generateCoherentMtfDemoSet(pair: PairDefinition, nowMs = Date.now()): Record<Timeframe, Candle[]> {
  const c1mLong = generateDemoCandles(pair, '1m', 1500, nowMs);
  const c1m = c1mLong.slice(-1000);
  const c30s = deriveSubMinuteFrom1mCandles(c1m, 30, pair, 1000);
  const c5s = deriveSubMinuteFrom1mCandles(c1m, 5, pair, 1000);

  const c5mDerived = aggregateCandles(c1mLong, 300);
  const c15mDerived = aggregateCandles(c1mLong, 900);

  const c5mFull = generateDemoCandles(pair, '5m', 1000, nowMs);
  const c15mFull = generateDemoCandles(pair, '15m', 1000, nowMs);

  const mergeTail = (base: Candle[], tail: Candle[]) => {
    const tailStart = tail[0]?.time ?? Infinity;
    const head = base.filter((c) => c.time < tailStart);
    return [...head, ...tail].slice(-1000);
  };

  return {
    '5s': c5s,
    '30s': c30s,
    '1m': c1m,
    '5m': mergeTail(c5mFull, c5mDerived),
    '15m': mergeTail(c15mFull, c15mDerived),
  };
}

export function nextSimulatedTick(
  pair: PairDefinition,
  lastPrice: number,
  tickSeedOffset = 0
): number {
  const jitter = (Math.random() - 0.495 + Math.sin((Date.now() / 1000 + tickSeedOffset) * 0.3) * 0.08) * pair.volatility * 0.32;
  const next = Math.max(pair.basePrice * 0.5, lastPrice * (1 + jitter));
  return Number(next.toFixed(pair.digits));
}
