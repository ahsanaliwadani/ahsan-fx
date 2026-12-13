import {
  adx,
  atr,
  bearishengulfingpattern,
  bollingerbands,
  bullishengulfingpattern,
  doji,
  ema,
  eveningstar,
  hammerpattern,
  macd,
  morningstar,
  rsi,
  shootingstar,
  stochastic,
} from 'technicalindicators';
import { Candle, IndicatorParams, IndicatorSnapshot, MarketStructure } from '../types/trading';
import { DEFAULT_INDICATOR_PARAMS } from './constants';

export interface PatternDetectionResult {
  patterns: string[];
  bullishScore: number;
  bearishScore: number;
}

export interface StructureAndLevels {
  structure: MarketStructure;
  supportLevels: number[];
  resistanceLevels: number[];
}

/**
 * Validates and cleans raw candle datasets:
 * - Removes duplicates by timestamp
 * - Sorts chronologically
 * - Rejects/filters zero-volume, negative/zero prices, or NaN values
 */
export function validateAndCleanCandles(candles: Candle[]): Candle[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const map = new Map<number, Candle>();

  for (const c of candles) {
    if (
      !c ||
      typeof c.time !== 'number' ||
      !Number.isFinite(c.time) ||
      typeof c.close !== 'number' ||
      !Number.isFinite(c.close) ||
      c.close <= 0 ||
      typeof c.open !== 'number' ||
      !Number.isFinite(c.open) ||
      c.open <= 0 ||
      typeof c.high !== 'number' ||
      !Number.isFinite(c.high) ||
      c.high <= 0 ||
      typeof c.low !== 'number' ||
      !Number.isFinite(c.low) ||
      c.low <= 0
    ) {
      continue;
    }
    // Standardize high/low boundaries
    const high = Math.max(c.open, c.close, c.high);
    const low = Math.min(c.open, c.close, c.low);
    const volume = Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 1;

    map.set(c.time, {
      time: Math.floor(c.time),
      open: c.open,
      high,
      low,
      close: c.close,
      volume,
    });
  }

  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

/**
 * Computes indicator series using technicalindicators library.
 * CRITICAL (No Lookahead): Callers must pass closed candles only (excluding the currently forming bar).
 */
export function computeIndicatorSeries(rawCandles: Candle[], params: IndicatorParams = DEFAULT_INDICATOR_PARAMS) {
  const candles = validateAndCleanCandles(rawCandles);
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);

  const ema9Series = closes.length >= params.emaFast ? ema({ period: params.emaFast, values: closes }) : [];
  const ema21Series = closes.length >= params.emaMid ? ema({ period: params.emaMid, values: closes }) : [];
  const ema50Series = closes.length >= params.emaSlow ? ema({ period: params.emaSlow, values: closes }) : [];
  const ema200Series = closes.length >= params.emaMacro ? ema({ period: params.emaMacro, values: closes }) : [];

  const rsiSeries = closes.length > params.rsiPeriod ? rsi({ period: params.rsiPeriod, values: closes }) : [];

  const macdSeries =
    closes.length > params.macdSlow + params.macdSignal
      ? macd({
          values: closes,
          fastPeriod: params.macdFast,
          slowPeriod: params.macdSlow,
          signalPeriod: params.macdSignal,
          SimpleMAOscillator: false,
          SimpleMASignal: false,
        })
      : [];

  const bbSeries =
    closes.length >= params.bbPeriod
      ? bollingerbands({
          period: params.bbPeriod,
          stdDev: params.bbStdDev,
          values: closes,
        })
      : [];

  const stochSeries =
    closes.length >= params.stochPeriod + params.stochSignal
      ? stochastic({
          high: highs,
          low: lows,
          close: closes,
          period: params.stochPeriod,
          signalPeriod: params.stochSignal,
        })
      : [];

  const atrSeries =
    closes.length > params.atrPeriod
      ? atr({
          high: highs,
          low: lows,
          close: closes,
          period: params.atrPeriod,
        })
      : [];

  const adxSeries =
    closes.length > params.adxPeriod * 2
      ? adx({
          high: highs,
          low: lows,
          close: closes,
          period: params.adxPeriod,
        })
      : [];

  const vwapSeries = computeSessionVwapSeries(candles);

  return {
    candles,
    ema9Series,
    ema21Series,
    ema50Series,
    ema200Series,
    rsiSeries,
    macdSeries,
    bbSeries,
    stochSeries,
    atrSeries,
    adxSeries,
    vwapSeries,
  };
}

export function snapshotAtIndex(
  series: ReturnType<typeof computeIndicatorSeries>,
  index: number
): IndicatorSnapshot {
  const getAt = <T>(arr: T[]): T | null => {
    if (!arr || arr.length === 0) return null;
    const offset = series.candles.length - arr.length;
    const targetIdx = index - offset;
    if (targetIdx >= 0 && targetIdx < arr.length) return arr[targetIdx] ?? null;
    if (index >= series.candles.length - 1) return arr[arr.length - 1] ?? null;
    return null;
  };

  const finiteOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const macdVal = getAt(series.macdSeries);
  const bbVal = getAt(series.bbSeries);
  const stochVal = getAt(series.stochSeries);
  const adxVal = getAt(series.adxSeries);
  const atrVal = finiteOrNull(getAt(series.atrSeries));

  return {
    ema9: finiteOrNull(getAt(series.ema9Series)),
    ema21: finiteOrNull(getAt(series.ema21Series)),
    ema50: finiteOrNull(getAt(series.ema50Series)),
    ema200: finiteOrNull(getAt(series.ema200Series)),
    rsi: finiteOrNull(getAt(series.rsiSeries)),
    macdLine: finiteOrNull(macdVal?.MACD),
    macdSignal: finiteOrNull(macdVal?.signal),
    macdHistogram: finiteOrNull(macdVal?.histogram),
    bbUpper: finiteOrNull(bbVal?.upper),
    bbMiddle: finiteOrNull(bbVal?.middle),
    bbLower: finiteOrNull(bbVal?.lower),
    bbPercentB: finiteOrNull(bbVal?.pb),
    stochK: finiteOrNull(stochVal?.k),
    stochD: finiteOrNull(stochVal?.d),
    atr: atrVal,
    atrBaseline: atrVal,
    adx: finiteOrNull(adxVal?.adx),
    pdi: finiteOrNull(adxVal?.pdi),
    mdi: finiteOrNull(adxVal?.mdi),
    vwap: finiteOrNull(getAt(series.vwapSeries)),
  };
}

export function extractLatestIndicators(
  candles: Candle[],
  params: IndicatorParams = DEFAULT_INDICATOR_PARAMS
): IndicatorSnapshot {
  const s = computeIndicatorSeries(candles, params);
  const snap = snapshotAtIndex(s, candles.length - 1);

  const finiteAtrHist = s.atrSeries.slice(-25, -1).filter((v) => typeof v === 'number' && Number.isFinite(v));
  const atrBaseline =
    finiteAtrHist.length >= 10
      ? finiteAtrHist.reduce((acc, v) => acc + v, 0) / finiteAtrHist.length
      : snap.atr;

  const efficiencyRatio = computeEfficiencyRatio(s.candles, 10);
  const { ratio: volumeRatio } = computeVolumeRatio(s.candles, 20);
  const choppiness = computeChoppinessIndex(s.candles, 14);
  const supertrend = computeSupertrendBias(s.candles, 10, 2.5);

  return {
    ...snap,
    atrBaseline,
    efficiencyRatio: Number(efficiencyRatio.toFixed(3)),
    volumeRatio: Number(volumeRatio.toFixed(2)),
    choppiness: Number(choppiness.toFixed(1)),
    supertrendDir: supertrend.direction,
  };
}

export function detectCandlestickPatterns(rawCandles: Candle[]): PatternDetectionResult {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length < 5) {
    return { patterns: [], bullishScore: 0, bearishScore: 0 };
  }

  const tail5 = candles.slice(-5);
  const tail3 = candles.slice(-3);
  const tail2 = candles.slice(-2);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];

  const toInput = (slice: Candle[]) => ({
    open: slice.map((c) => c.open),
    high: slice.map((c) => c.high),
    low: slice.map((c) => c.low),
    close: slice.map((c) => c.close),
  });

  const patterns: string[] = [];
  let bullishScore = 0;
  let bearishScore = 0;

  try {
    if (bullishengulfingpattern(toInput(tail2))) {
      patterns.push('Bullish Engulfing');
      bullishScore += 2;
    }
    if (bearishengulfingpattern(toInput(tail2))) {
      patterns.push('Bearish Engulfing');
      bearishScore += 2;
    }
    if (morningstar(toInput(tail3))) {
      patterns.push('Morning Star');
      bullishScore += 2;
    }
    if (eveningstar(toInput(tail3))) {
      patterns.push('Evening Star');
      bearishScore += 2;
    }
    if (hammerpattern(toInput(tail5))) {
      patterns.push('Hammer / Pin Bar');
      bullishScore += 1.5;
    }
    if (shootingstar(toInput(tail5))) {
      patterns.push('Shooting Star');
      bearishScore += 1.5;
    }
    if (doji(toInput(candles.slice(-1)))) {
      patterns.push('Doji');
    }
  } catch {
    // Geometric fallbacks below remain active
  }

  const body = Math.abs(last.close - last.open);
  const range = Math.max(1e-9, last.high - last.low);
  const upperWick = last.high - Math.max(last.open, last.close);
  const lowerWick = Math.min(last.open, last.close) - last.low;

  if (!patterns.includes('Hammer / Pin Bar') && lowerWick >= body * 2.1 && upperWick <= range * 0.2 && body / range <= 0.35) {
    patterns.push('Bullish Pin Bar');
    bullishScore += 1.5;
  }
  if (!patterns.includes('Shooting Star') && upperWick >= body * 2.1 && lowerWick <= range * 0.2 && body / range <= 0.35) {
    patterns.push('Bearish Shooting Star');
    bearishScore += 1.5;
  }
  if (!patterns.includes('Doji') && body / range <= 0.1) {
    patterns.push('Doji');
  }

  if (
    !patterns.includes('Bullish Engulfing') &&
    prev.close < prev.open &&
    last.close > last.open &&
    last.open <= prev.close &&
    last.close >= prev.open
  ) {
    patterns.push('Bullish Engulfing');
    bullishScore += 2;
  }
  if (
    !patterns.includes('Bearish Engulfing') &&
    prev.close > prev.open &&
    last.close < last.open &&
    last.open >= prev.close &&
    last.close <= prev.open
  ) {
    patterns.push('Bearish Engulfing');
    bearishScore += 2;
  }

  return { patterns, bullishScore, bearishScore };
}

function clusterLevels(levels: number[], tolerance: number, maxCount = 3): number[] {
  if (levels.length === 0) return [];
  const sorted = [...levels].sort((a, b) => a - b);
  const clusters: { sum: number; count: number }[] = [];

  for (const lvl of sorted) {
    const existing = clusters.find((c) => Math.abs(c.sum / c.count - lvl) <= tolerance);
    if (existing) {
      existing.sum += lvl;
      existing.count += 1;
    } else {
      clusters.push({ sum: lvl, count: 1 });
    }
  }

  return clusters
    .sort((a, b) => b.count - a.count)
    .slice(0, maxCount)
    .map((c) => c.sum / c.count)
    .sort((a, b) => a - b);
}

export function detectStructureAndLevels(rawCandles: Candle[]): StructureAndLevels {
  const candles = validateAndCleanCandles(rawCandles);
  const window = candles.slice(-140);
  if (window.length < 15) {
    return {
      structure: 'RANGING',
      supportLevels: [],
      resistanceLevels: [],
    };
  }

  const swingHighs: number[] = [];
  const swingLows: number[] = [];

  for (let i = 2; i < window.length - 2; i++) {
    const curr = window[i];
    if (
      curr.high > window[i - 1].high &&
      curr.high > window[i - 2].high &&
      curr.high >= window[i + 1].high &&
      curr.high >= window[i + 2].high
    ) {
      swingHighs.push(curr.high);
    }
    if (
      curr.low < window[i - 1].low &&
      curr.low < window[i - 2].low &&
      curr.low <= window[i + 1].low &&
      curr.low <= window[i + 2].low
    ) {
      swingLows.push(curr.low);
    }
  }

  const lastPrice = window[window.length - 1].close;
  const avgRange =
    window.slice(-20).reduce((acc, c) => acc + (c.high - c.low), 0) / Math.max(1, Math.min(20, window.length));
  const tolerance = Math.max(avgRange * 0.65, lastPrice * 0.0008);

  const supportCandidates = swingLows.filter((l) => l <= lastPrice * 1.003);
  const resistanceCandidates = swingHighs.filter((h) => h >= lastPrice * 0.997);

  const supportLevels = clusterLevels(supportCandidates.length ? supportCandidates : swingLows.slice(-4), tolerance, 2);
  const resistanceLevels = clusterLevels(
    resistanceCandidates.length ? resistanceCandidates : swingHighs.slice(-4),
    tolerance,
    2
  );

  let structure: MarketStructure = 'RANGING';
  if (swingHighs.length >= 2 && swingLows.length >= 2) {
    const h1 = swingHighs[swingHighs.length - 2];
    const h2 = swingHighs[swingHighs.length - 1];
    const l1 = swingLows[swingLows.length - 2];
    const l2 = swingLows[swingLows.length - 1];

    if (h2 > h1 && l2 > l1) {
      structure = 'BULLISH_HH_HL';
    } else if (h2 < h1 && l2 < l1) {
      structure = 'BEARISH_LH_LL';
    }
  }

  return {
    structure,
    supportLevels,
    resistanceLevels,
  };
}

export function aggregateCandles(rawCandles: Candle[], targetTfSeconds: number): Candle[] {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length === 0) return [];
  const buckets = new Map<number, Candle>();

  for (const c of candles) {
    const bucketTime = Math.floor(c.time / targetTfSeconds) * targetTfSeconds;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function computeSessionVwapSeries(candles: Candle[]): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  let cumPV = 0;
  let cumV = 0;
  let currentDay = -1;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const day = Math.floor(c.time / 86400);
    if (day !== currentDay) {
      cumPV = 0;
      cumV = 0;
      currentDay = day;
    }
    const typical = (c.high + c.low + c.close) / 3;
    const vol = c.volume > 0 ? c.volume : 1;
    cumPV += typical * vol;
    cumV += vol;
    out[i] = cumV > 0 ? cumPV / cumV : typical;
  }
  return out;
}

/**
 * Kaufman Efficiency Ratio (0..1):
 * Close to 1.0 = clean directional momentum; close to 0.0 = noisy chop where breakouts fail.
 */
export function computeEfficiencyRatio(rawCandles: Candle[], period = 10): number {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length <= period) return 0.5;
  const startIdx = candles.length - 1 - period;
  const netMove = Math.abs(candles[candles.length - 1].close - candles[startIdx].close);
  let pathSum = 0;
  for (let i = startIdx + 1; i < candles.length; i++) {
    pathSum += Math.abs(candles[i].close - candles[i - 1].close);
  }
  if (pathSum <= 0) return 0;
  return Math.max(0, Math.min(1, netMove / pathSum));
}

/**
 * Choppiness Index (0..100, standard period 14):
 * >= 61.8 indicates tight sideways consolidation / choppy whipsaw range.
 * <= 48.0 (and especially <= 38.2) indicates clean directional trend expansion.
 */
export function computeChoppinessIndex(rawCandles: Candle[], period = 14): number {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length < period + 2 || period < 2) return 50;

  let trSum = 0;
  let highestHigh = -Infinity;
  let lowestLow = Infinity;
  const startIdx = candles.length - period;

  for (let i = startIdx; i < candles.length; i++) {
    const curr = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trSum += tr;
    if (curr.high > highestHigh) highestHigh = curr.high;
    if (curr.low < lowestLow) lowestLow = curr.low;
  }

  const range = highestHigh - lowestLow;
  if (range <= 0 || trSum <= 0) return 100;
  const raw = (100 * Math.log10(trSum / range)) / Math.log10(period);
  if (!Number.isFinite(raw)) return 50;
  return Math.max(0, Math.min(100, raw));
}

export interface SupertrendBias {
  direction: 'UP' | 'DOWN';
  flippedThisBar: boolean;
  flippedRecently: boolean;
  stopLevel: number;
}

/**
 * Supertrend (ATR period 10, multiplier 2.5):
 * Trailing volatility stop that prevents trading against established micro-trends
 * and highlights fresh directional flips.
 */
export function computeSupertrendBias(
  rawCandles: Candle[],
  period = 10,
  multiplier = 2.5
): SupertrendBias {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length < period + 3) {
    const last = candles[candles.length - 1];
    const first = candles[0];
    const up = !last || !first || last.close >= first.open;
    return {
      direction: up ? 'UP' : 'DOWN',
      flippedThisBar: false,
      flippedRecently: false,
      stopLevel: last?.close ?? 0,
    };
  }

  const n = candles.length;
  const trArr = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trArr[i] = Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  }

  const atrArr = new Array<number>(n).fill(0);
  let seedSum = 0;
  for (let i = 1; i <= period; i++) seedSum += trArr[i];
  atrArr[period] = seedSum / period;
  for (let i = period + 1; i < n; i++) {
    atrArr[i] = (atrArr[i - 1] * (period - 1) + trArr[i]) / period;
  }

  let finalUpper = 0;
  let finalLower = 0;
  let dir: 'UP' | 'DOWN' = candles[period].close >= candles[period].open ? 'UP' : 'DOWN';
  const dirHistory: Array<'UP' | 'DOWN'> = [];

  for (let i = period; i < n; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const hl2 = (c.high + c.low) / 2;
    const band = Math.max(1e-9, atrArr[i] * multiplier);
    const basicUpper = hl2 + band;
    const basicLower = hl2 - band;

    if (i === period) {
      finalUpper = basicUpper;
      finalLower = basicLower;
    } else {
      finalUpper = basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
      finalLower = basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;
    }

    if (dir === 'UP' && c.close < finalLower) {
      dir = 'DOWN';
    } else if (dir === 'DOWN' && c.close > finalUpper) {
      dir = 'UP';
    }
    dirHistory.push(dir);
  }

  const len = dirHistory.length;
  const latestDir = dirHistory[len - 1] ?? 'UP';
  const flippedThisBar = len >= 2 && dirHistory[len - 1] !== dirHistory[len - 2];
  const flippedRecently =
    flippedThisBar ||
    (len >= 3 && dirHistory[len - 1] !== dirHistory[len - 3]) ||
    (len >= 4 && dirHistory[len - 1] !== dirHistory[len - 4]);

  return {
    direction: latestDir,
    flippedThisBar,
    flippedRecently,
    stopLevel: latestDir === 'UP' ? finalLower : finalUpper,
  };
}

export function computeVolumeRatio(
  rawCandles: Candle[],
  lookback = 20
): { ratio: number; hasRealVolume: boolean } {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length < lookback + 1) {
    return { ratio: 1, hasRealVolume: false };
  }
  const history = candles.slice(-lookback - 1, -1);
  const vols = history.map((c) => c.volume);
  const minV = Math.min(...vols);
  const maxV = Math.max(...vols);
  if (maxV <= 0 || maxV - minV < 1e-6) {
    return { ratio: 1, hasRealVolume: false };
  }
  const avgVol = vols.reduce((acc, v) => acc + v, 0) / vols.length;
  if (avgVol <= 0) return { ratio: 1, hasRealVolume: false };
  const lastVol = candles[candles.length - 1].volume;
  return { ratio: lastVol / avgVol, hasRealVolume: true };
}

/**
 * Ordinary Least Squares linear regression slope (price change per bar) over last `period` bars.
 * Filters single-bar candle noise to reveal true directional drift.
 */
export function computeLinearRegressionSlope(rawCandles: Candle[], period = 14): number {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length < period || period < 3) return 0;
  const slice = candles.slice(-period);
  const n = slice.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = slice[i].close;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

/**
 * Signed multi-bar orderflow candle body control imbalance in [-1, +1].
 * Measures net buyer vs seller body dominance weighted toward the most recent closed bars.
 */
export function computeOrderflowImbalance(rawCandles: Candle[], lookback = 3): number {
  const candles = validateAndCleanCandles(rawCandles);
  if (candles.length === 0) return 0;
  const slice = candles.slice(-lookback);
  let weightedSum = 0;
  let weightTotal = 0;
  for (let i = 0; i < slice.length; i++) {
    const c = slice[i];
    const range = Math.max(1e-9, c.high - c.low);
    const delta = (c.close - c.open) / range;
    const w = i + 1;
    weightedSum += delta * w;
    weightTotal += w;
  }
  return weightTotal > 0 ? Math.max(-1, Math.min(1, weightedSum / weightTotal)) : 0;
}

export interface BreakoutDiagnostics {
  isUpBreakoutAttempt: boolean;
  isDownBreakoutAttempt: boolean;
  falseBreakoutUp: boolean;
  falseBreakoutDown: boolean;
  confirmedBreakoutUp: boolean;
  confirmedBreakoutDown: boolean;
  liquiditySweepUp: boolean;
  liquiditySweepDown: boolean;
  isVolatilitySqueeze: boolean;
  bullishDivergence: boolean;
  bearishDivergence: boolean;
  efficiencyRatio: number;
  volumeRatio: number;
  hasRealVolume: boolean;
}

export function detectBreakoutQuality(
  rawCandles: Candle[],
  rsiSeries: number[],
  atrVal: number,
  bbPercentB: number,
  bbSeries: Array<{ upper: number; middle: number; lower: number }> = []
): BreakoutDiagnostics {
  const candles = validateAndCleanCandles(rawCandles);
  const efficiencyRatio = computeEfficiencyRatio(candles, 10);
  const { ratio: volumeRatio, hasRealVolume } = computeVolumeRatio(candles, 20);

  let isVolatilitySqueeze = false;
  if (bbSeries.length >= 20) {
    const widths = bbSeries
      .slice(-20)
      .map((b) => (b.middle > 0 ? (b.upper - b.lower) / b.middle : 0));
    const currentWidth = widths[widths.length - 1] ?? 0;
    const avgWidth = widths.reduce((acc, v) => acc + v, 0) / widths.length;
    if (avgWidth > 0 && currentWidth < avgWidth * 0.65) {
      isVolatilitySqueeze = true;
    }
  }

  if (candles.length < 16) {
    return {
      isUpBreakoutAttempt: false,
      isDownBreakoutAttempt: false,
      falseBreakoutUp: false,
      falseBreakoutDown: false,
      confirmedBreakoutUp: false,
      confirmedBreakoutDown: false,
      liquiditySweepUp: false,
      liquiditySweepDown: false,
      isVolatilitySqueeze,
      bullishDivergence: false,
      bearishDivergence: false,
      efficiencyRatio,
      volumeRatio,
      hasRealVolume,
    };
  }

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const lookbackBars = candles.slice(-14, -1);
  const rangeHigh = Math.max(...lookbackBars.map((c) => c.high));
  const rangeLow = Math.min(...lookbackBars.map((c) => c.low));

  const range = Math.max(1e-9, last.high - last.low);
  const body = Math.abs(last.close - last.open);
  const bodyRatio = body / range;
  const clv = (last.close - last.low) / range;
  const upperWick = last.high - Math.max(last.open, last.close);
  const lowerWick = Math.min(last.open, last.close) - last.low;

  // RSI Divergence across recent 12 bars vs current bar
  let bearishDivergence = false;
  let bullishDivergence = false;
  if (rsiSeries.length >= 14) {
    const latestRsi = rsiSeries[rsiSeries.length - 1];
    const recentSlice = candles.slice(-13, -2);
    const recentRsiOffset = rsiSeries.length - candles.length;
    let priorHigh = -Infinity;
    let priorHighRsi = 50;
    let priorLow = Infinity;
    let priorLowRsi = 50;

    for (let i = 0; i < recentSlice.length; i++) {
      const candleIdx = candles.length - 13 + i;
      const rIdx = candleIdx + recentRsiOffset;
      const barRsi = rIdx >= 0 && rIdx < rsiSeries.length ? rsiSeries[rIdx] : 50;
      if (recentSlice[i].high > priorHigh) {
        priorHigh = recentSlice[i].high;
        priorHighRsi = barRsi;
      }
      if (recentSlice[i].low < priorLow) {
        priorLow = recentSlice[i].low;
        priorLowRsi = barRsi;
      }
    }

    if (last.high >= priorHigh && latestRsi < priorHighRsi - 2.2 && priorHighRsi >= 58) {
      bearishDivergence = true;
    }
    if (last.low <= priorLow && latestRsi > priorLowRsi + 2.2 && priorLowRsi <= 42) {
      bullishDivergence = true;
    }
  }

  const pokeTolerance = atrVal * 0.08;
  const isUpBreakoutAttempt = last.high > rangeHigh + pokeTolerance || (prev.high > rangeHigh && last.high >= rangeHigh);
  const isDownBreakoutAttempt = last.low < rangeLow - pokeTolerance || (prev.low < rangeLow && last.low <= rangeLow);

  const failedHoldUp =
    (last.high > rangeHigh && last.close <= rangeHigh) ||
    (prev.high > rangeHigh && prev.close <= rangeHigh && last.close <= prev.high);
  const weakUpMomentum =
    isUpBreakoutAttempt &&
    (bodyRatio < 0.40 ||
      clv < 0.56 ||
      upperWick > Math.max(body * 0.9, range * 0.4) ||
      (hasRealVolume && volumeRatio < 0.88) ||
      efficiencyRatio < 0.25 ||
      bearishDivergence);

  const falseBreakoutUp = failedHoldUp || weakUpMomentum || (bbPercentB >= 0.94 && upperWick > body * 1.05 && bearishDivergence);

  const failedHoldDown =
    (last.low < rangeLow && last.close >= rangeLow) ||
    (prev.low < rangeLow && prev.close >= rangeLow && last.close >= prev.low);
  const weakDownMomentum =
    isDownBreakoutAttempt &&
    (bodyRatio < 0.40 ||
      clv > 0.44 ||
      lowerWick > Math.max(body * 0.9, range * 0.4) ||
      (hasRealVolume && volumeRatio < 0.88) ||
      efficiencyRatio < 0.25 ||
      bullishDivergence);

  const falseBreakoutDown = failedHoldDown || weakDownMomentum || (bbPercentB <= 0.06 && lowerWick > body * 1.05 && bullishDivergence);

  const liquiditySweepUp =
    last.high > rangeHigh + atrVal * 0.05 &&
    last.close < rangeHigh &&
    clv <= 0.45 &&
    upperWick > Math.max(body * 1.35, range * 0.42);

  const liquiditySweepDown =
    last.low < rangeLow - atrVal * 0.05 &&
    last.close > rangeLow &&
    clv >= 0.55 &&
    lowerWick > Math.max(body * 1.35, range * 0.42);

  const confirmedBreakoutUp =
    isUpBreakoutAttempt &&
    !falseBreakoutUp &&
    last.close > rangeHigh &&
    bodyRatio >= 0.46 &&
    clv >= 0.62 &&
    efficiencyRatio >= 0.30 &&
    (!hasRealVolume || volumeRatio >= 1.0);

  const confirmedBreakoutDown =
    isDownBreakoutAttempt &&
    !falseBreakoutDown &&
    last.close < rangeLow &&
    bodyRatio >= 0.46 &&
    clv <= 0.38 &&
    efficiencyRatio >= 0.30 &&
    (!hasRealVolume || volumeRatio >= 1.0);

  return {
    isUpBreakoutAttempt,
    isDownBreakoutAttempt,
    falseBreakoutUp,
    falseBreakoutDown,
    confirmedBreakoutUp,
    confirmedBreakoutDown,
    liquiditySweepUp,
    liquiditySweepDown,
    isVolatilitySqueeze,
    bullishDivergence,
    bearishDivergence,
    efficiencyRatio,
    volumeRatio,
    hasRealVolume,
  };
}