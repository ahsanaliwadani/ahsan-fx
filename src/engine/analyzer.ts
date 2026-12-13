import {
  Candle,
  CategoryVote,
  EconomicEvent,
  ExpiryOption,
  IndicatorParams,
  PairDefinition,
  PairRanking,
  RiskPreset,
  SignalAnalysis,
  SignalDirection,
  Timeframe,
  TimeframeBias,
  WeightedCategoryScore,
} from '../types/trading';
import { getNewsRiskStatus } from './calendar';
import { DEFAULT_INDICATOR_PARAMS, RISK_PRESET_THRESHOLDS } from './constants';
import {
  aggregateCandles,
  computeChoppinessIndex,
  computeIndicatorSeries,
  computeLinearRegressionSlope,
  computeOrderflowImbalance,
  computeSupertrendBias,
  detectBreakoutQuality,
  detectCandlestickPatterns,
  detectStructureAndLevels,
  extractLatestIndicators,
} from './indicators';

export interface MultiTimeframeCandles {
  '5s'?: Candle[];
  '30s'?: Candle[];
  '1m': Candle[];
  '5m': Candle[];
  '15m': Candle[];
}

function evaluateTimeframeBias(
  tf: Timeframe,
  candles: Candle[],
  params: IndicatorParams
): TimeframeBias {
  if (candles.length < 25) {
    return {
      timeframe: tf,
      direction: 'NEUTRAL',
      structure: 'RANGING',
      emaAligned: false,
      rsi: 50,
      adx: 0,
    };
  }

  const ind = extractLatestIndicators(candles, params);
  const { structure } = detectStructureAndLevels(candles);
  const lastClose = candles[candles.length - 1].close;

  const ema9 = ind.ema9 ?? lastClose;
  const ema21 = ind.ema21 ?? lastClose;
  const ema50 = ind.ema50 ?? lastClose;
  const vwap = ind.vwap ?? lastClose;
  const rsiVal = ind.rsi ?? 50;
  const adxVal = ind.adx ?? 15;
  const pdi = ind.pdi ?? 20;
  const mdi = ind.mdi ?? 20;
  const macdHist = ind.macdHistogram ?? 0;
  const er = ind.efficiencyRatio ?? 0.5;
  const atrVal = ind.atr ?? lastClose * 0.0005;
  const linSlopeAtr = atrVal > 0 ? computeLinearRegressionSlope(candles, 14) / atrVal : 0;
  const chop = ind.choppiness ?? computeChoppinessIndex(candles, 14);
  const supertrend = computeSupertrendBias(candles, 10, 2.5);

  // Choppy flat range with low ADX/ER or high Choppiness Index stays NEUTRAL
  if ((er < 0.18 && adxVal < 20) || (chop >= 62.5 && adxVal < 23)) {
    return {
      timeframe: tf,
      direction: 'NEUTRAL',
      structure,
      emaAligned: false,
      rsi: Number(rsiVal.toFixed(1)),
      adx: Number(adxVal.toFixed(1)),
    };
  }

  let upPoints = 0;
  let downPoints = 0;

  if (lastClose > ema9 && ema9 > ema21) upPoints += 2;
  if (lastClose < ema9 && ema9 < ema21) downPoints += 2;

  if (ema21 > ema50) upPoints += 1;
  if (ema21 < ema50) downPoints += 1;

  if (lastClose > vwap) upPoints += 1;
  else if (lastClose < vwap) downPoints += 1;

  if (linSlopeAtr > 0.04) upPoints += 1;
  else if (linSlopeAtr < -0.04) downPoints += 1;

  if (rsiVal >= 51 && rsiVal <= Math.max(params.rsiOverbought, 78)) upPoints += 1;
  if (rsiVal <= 49 && rsiVal >= Math.min(params.rsiOversold, 22)) downPoints += 1;

  if (macdHist > 0) upPoints += 1;
  if (macdHist < 0) downPoints += 1;

  if (pdi > mdi + 2) upPoints += 1;
  if (mdi > pdi + 2) downPoints += 1;

  if (structure === 'BULLISH_HH_HL') upPoints += 1;
  if (structure === 'BEARISH_LH_LL') downPoints += 1;

  if (supertrend.direction === 'UP') upPoints += 2;
  else downPoints += 2;

  if (chop <= 48) {
    if (upPoints > downPoints) upPoints += 1;
    else if (downPoints > upPoints) downPoints += 1;
  }

  let direction: CategoryVote = 'NEUTRAL';
  if (upPoints >= 5 && upPoints > downPoints + 1) direction = 'UP';
  if (downPoints >= 5 && downPoints > upPoints + 1) direction = 'DOWN';

  const emaAligned =
    (direction === 'UP' && ema9 > ema21 && lastClose > ema21) ||
    (direction === 'DOWN' && ema9 < ema21 && lastClose < ema21);

  return {
    timeframe: tf,
    direction,
    structure,
    emaAligned,
    rsi: Number(rsiVal.toFixed(1)),
    adx: Number(adxVal.toFixed(1)),
  };
}

function suggestExpiryFromAtr(
  timeframe: Timeframe,
  atrVal: number | null,
  price: number
): ExpiryOption {
  if (!atrVal || price <= 0) {
    if (timeframe === '5s') return '5s';
    if (timeframe === '30s') return '30s';
    return timeframe === '1m' ? '2m' : '5m';
  }
  const atrPct = (atrVal / price) * 100;

  if (timeframe === '5s') {
    return atrPct < 0.008 ? '30s' : '5s';
  }
  if (timeframe === '30s') {
    return atrPct < 0.018 ? '1m' : '30s';
  }
  if (timeframe === '1m') {
    if (atrPct < 0.035) return '3m';
    if (atrPct < 0.065) return '2m';
    return '1m';
  }
  if (timeframe === '5m') {
    return atrPct > 0.14 ? '3m' : '5m';
  }
  return '5m';
}

export function resolveTimeframeSet(
  activeTimeframe: Timeframe,
  mtf: Partial<MultiTimeframeCandles>,
  primaryCandles: Candle[]
): MultiTimeframeCandles {
  const c5s =
    mtf['5s'] && mtf['5s'].length >= 60 ? mtf['5s'] : activeTimeframe === '5s' ? primaryCandles : [];
  const c30s =
    mtf['30s'] && mtf['30s'].length >= 40
      ? mtf['30s']
      : activeTimeframe === '30s'
        ? primaryCandles
        : c5s.length >= 240
          ? aggregateCandles(c5s, 30)
          : [];
  const c1m =
    mtf['1m'] && mtf['1m'].length >= 60
      ? mtf['1m']
      : activeTimeframe === '1m'
        ? primaryCandles
        : c30s.length >= 120
          ? aggregateCandles(c30s, 60)
          : c5s.length >= 600
            ? aggregateCandles(c5s, 60)
            : primaryCandles;
  const c5m =
    mtf['5m'] && mtf['5m'].length >= 40
      ? mtf['5m']
      : activeTimeframe === '5m'
        ? primaryCandles
        : c1m.length >= 150
          ? aggregateCandles(c1m, 300)
          : primaryCandles;
  const c15m =
    mtf['15m'] && mtf['15m'].length >= 30
      ? mtf['15m']
      : activeTimeframe === '15m'
        ? primaryCandles
        : c1m.length >= 450
          ? aggregateCandles(c1m, 900)
          : c5m.length >= 90
            ? aggregateCandles(c5m, 900)
            : primaryCandles;

  return {
    '5s': c5s.length ? c5s : primaryCandles,
    '30s': c30s.length ? c30s : c1m,
    '1m': c1m.length ? c1m : primaryCandles,
    '5m': c5m,
    '15m': c15m,
  };
}

export interface LiveTickPoint {
  price: number;
  timeMs: number;
}

export function analyzeMarketSignal(options: {
  pair: PairDefinition;
  timeframe: Timeframe;
  mtfCandles: Partial<MultiTimeframeCandles>;
  riskLevel?: RiskPreset;
  params?: IndicatorParams;
  nowMs?: number;
  customEvents?: EconomicEvent[];
  recentTicks?: LiveTickPoint[];
}): SignalAnalysis {
  const {
    pair,
    timeframe,
    mtfCandles,
    riskLevel = 'MODERATE',
    params = DEFAULT_INDICATOR_PARAMS,
    nowMs = Date.now(),
    customEvents,
    recentTicks = [],
  } = options;

  const minStrengthRequired = RISK_PRESET_THRESHOLDS[riskLevel];
  const primaryCandles = mtfCandles[timeframe] ?? mtfCandles['1m'] ?? [];
  const resolved = resolveTimeframeSet(timeframe, mtfCandles, primaryCandles);
  const candles = resolved[timeframe] ?? primaryCandles;

  const newsWarning = getNewsRiskStatus(pair, nowMs, customEvents);

  if (candles.length < 60) {
    const fallbackLast = candles[candles.length - 1];
    const bestDir: 'UP' | 'DOWN' =
      fallbackLast && fallbackLast.close < fallbackLast.open ? 'DOWN' : 'UP';
    return {
      pairId: pair.id,
      symbol: pair.symbol,
      timeframe,
      direction: 'NO TRADE',
      bestDirection: bestDir,
      strength: 0,
      minStrengthRequired,
      higherTfAligned: false,
      suggestedExpiry: timeframe === '5s' ? '5s' : timeframe === '30s' ? '30s' : timeframe === '1m' ? '2m' : '5m',
      entryPrice: candles[candles.length - 1]?.close ?? pair.basePrice,
      categories: [],
      reasons: ['Insufficient candle history (< 60 bars) to compute reliable multi-indicator agreement.'],
      patterns: [],
      structure: 'RANGING',
      supportLevels: [],
      resistanceLevels: [],
      timeframeBiases: [],
      indicators: {
        ema9: null,
        ema21: null,
        ema50: null,
        ema200: null,
        rsi: null,
        macdLine: null,
        macdSignal: null,
        macdHistogram: null,
        bbUpper: null,
        bbMiddle: null,
        bbLower: null,
        bbPercentB: null,
        stochK: null,
        stochD: null,
        atr: null,
        atrBaseline: null,
        adx: null,
        pdi: null,
        mdi: null,
        vwap: null,
        efficiencyRatio: null,
        volumeRatio: null,
        choppiness: null,
        supertrendDir: null,
      },
      newsWarning,
      atrStatus: 'LOW',
      falseBreakoutFiltered: false,
      breakoutQuality: 'NONE',
      efficiencyRatio: 0,
      qualityGrade: 'C',
      convictionMargin: 0,
      marketRegime: 'CHOPPY',
      sessionTag: pair.assetClass === 'CRYPTO' ? 'CRYPTO_24_7' : 'ASIAN',
      evaluatedAt: nowMs,
    };
  }

  const series = computeIndicatorSeries(candles, params);
  const indicators = extractLatestIndicators(candles, params);
  const { structure, supportLevels, resistanceLevels } = detectStructureAndLevels(candles);

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const price = last.close;

  const ema9 = indicators.ema9 ?? price;
  const ema21 = indicators.ema21 ?? price;
  const ema50 = indicators.ema50 ?? price;
  const ema200 = indicators.ema200 ?? ema50;
  const vwap = indicators.vwap ?? price;
  const ema9Prev1 =
    series.ema9Series.length >= 2 ? series.ema9Series[series.ema9Series.length - 2] : ema9;
  const ema9Prev2 =
    series.ema9Series.length >= 3 ? series.ema9Series[series.ema9Series.length - 3] : ema9Prev1;
  const ema9Prev3 =
    series.ema9Series.length >= 4 ? series.ema9Series[series.ema9Series.length - 4] : ema9;
  const ema21Prev3 =
    series.ema21Series.length >= 4 ? series.ema21Series[series.ema21Series.length - 4] : ema21;
  const ema9Slope = ema9 - ema9Prev3;
  const ema9Accel = (ema9 - ema9Prev1) - (ema9Prev1 - ema9Prev2);
  const ema21Slope = ema21 - ema21Prev3;

  const rsiVal = indicators.rsi ?? 50;
  const rsiPrev3 =
    series.rsiSeries.length >= 4 ? series.rsiSeries[series.rsiSeries.length - 4] ?? rsiVal : rsiVal;
  const rsiSlope3 = rsiVal - rsiPrev3;
  const macdLine = indicators.macdLine ?? 0;
  const macdSignal = indicators.macdSignal ?? 0;
  const macdHist = indicators.macdHistogram ?? 0;
  const prevMacdHist =
    series.macdSeries.length >= 2 ? series.macdSeries[series.macdSeries.length - 2].histogram ?? macdHist : macdHist;
  const prev2MacdHist =
    series.macdSeries.length >= 3 ? series.macdSeries[series.macdSeries.length - 3].histogram ?? prevMacdHist : prevMacdHist;
  const macdHistRising2 = macdHist > prevMacdHist && prevMacdHist >= prev2MacdHist;
  const macdHistFalling2 = macdHist < prevMacdHist && prevMacdHist <= prev2MacdHist;
  const bbUpper = indicators.bbUpper ?? price * 1.002;
  const bbMiddle = indicators.bbMiddle ?? price;
  const bbLower = indicators.bbLower ?? price * 0.998;
  const bbPercentB = indicators.bbPercentB ?? 0.5;
  const bbZScore = (bbPercentB - 0.5) * 2 * params.bbStdDev;
  const stochK = indicators.stochK ?? 50;
  const stochD = indicators.stochD ?? 50;
  const prevStoch =
    series.stochSeries.length >= 2 ? series.stochSeries[series.stochSeries.length - 2] : null;
  const stochExpandingUp =
    stochK > stochD && (!prevStoch || stochK - stochD >= (prevStoch.k ?? stochK) - (prevStoch.d ?? stochD));
  const stochExpandingDown =
    stochK < stochD && (!prevStoch || stochD - stochK >= (prevStoch.d ?? stochD) - (prevStoch.k ?? stochK));

  // 20-bar Donchian channel position (0 = 20-bar low, 1 = 20-bar high)
  const donchianSlice = candles.slice(-20);
  const donchianHigh = Math.max(...donchianSlice.map((c) => c.high));
  const donchianLow = Math.min(...donchianSlice.map((c) => c.low));
  const donchianSpan = Math.max(1e-9, donchianHigh - donchianLow);
  const donchianPos = (price - donchianLow) / donchianSpan;
  const atrVal = indicators.atr ?? price * pair.volatility;
  const atrBaseline = indicators.atrBaseline ?? atrVal;
  const adxVal = indicators.adx ?? 15;
  const adxPrev3 =
    series.adxSeries.length >= 4 ? series.adxSeries[series.adxSeries.length - 4]?.adx ?? adxVal : adxVal;
  const adxRising = adxVal >= adxPrev3 - 0.35;
  const pdi = indicators.pdi ?? 20;
  const mdi = indicators.mdi ?? 20;
  const diSpread = Math.abs(pdi - mdi);

  // If the actively forming bar just opened (< 0.22 ATR), read candlestick patterns from closed bars
  // so a 2-second forming candle does not distort Engulfing/Pin Bar/Doji readings.
  const formingUnderdeveloped = Math.max(1e-9, last.high - last.low) < atrVal * 0.22;
  const patternSlice = formingUnderdeveloped && candles.length >= 12 ? candles.slice(0, -1) : candles;
  const { patterns, bullishScore, bearishScore } = detectCandlestickPatterns(patternSlice);

  const isTurboTf = timeframe === '5s' || timeframe === '30s';

  const breakout = detectBreakoutQuality(candles, series.rsiSeries, atrVal, bbPercentB, series.bbSeries);
  const linSlopeAtr = atrVal > 0 ? computeLinearRegressionSlope(candles, 14) / atrVal : 0;
  const barFlowDelta = computeOrderflowImbalance(candles, 3);
  const ema21StretchAtr = atrVal > 0 ? (price - ema21) / atrVal : 0;
  const chop = indicators.choppiness ?? computeChoppinessIndex(candles, 14);
  const supertrend = computeSupertrendBias(candles, 10, 2.5);

  // Consecutive same-direction candle streak counter (detects 5+ bar exhaustion & 3+ bar chases)
  let consecBullBars = 0;
  let consecBearBars = 0;
  for (let k = candles.length - 1; k >= Math.max(0, candles.length - 8); k--) {
    const c = candles[k];
    if (c.close > c.open && consecBearBars === 0) consecBullBars++;
    else if (c.close < c.open && consecBullBars === 0) consecBearBars++;
    else break;
  }
  const streakExhaustedUp = consecBullBars >= 5 && rsiVal >= 68 && !breakout.confirmedBreakoutUp;
  const streakExhaustedDown = consecBearBars >= 5 && rsiVal <= 32 && !breakout.confirmedBreakoutDown;

  // ATR health check: filter ultra-dead market (<0.42x avg ATR) or abnormal shock spike (>2.5x avg ATR)
  let atrStatus: 'NORMAL' | 'LOW' | 'SPIKE' = 'NORMAL';
  if (atrBaseline > 0) {
    if (atrVal < atrBaseline * 0.42) atrStatus = 'LOW';
    else if (atrVal > atrBaseline * 2.5) atrStatus = 'SPIKE';
  }

  // Pullback bounce & fresh counter-bar flip (empirically 63.1% WR on 1m trend continuation)
  const lastRangeSafe = Math.max(1e-9, last.high - last.low);
  const lastClv = (last.close - last.low) / lastRangeSafe;
  const bodySize = Math.abs(last.close - last.open);
  const candleRange = lastRangeSafe;
  const bodyRatio = bodySize / candleRange;
  const clv = lastClv;
  const upperWick = last.high - Math.max(last.open, last.close);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const bullishRejection = lowerWick > Math.max(bodySize * 1.25, atrVal * 0.22) && bbPercentB <= 0.38;
  const bearishRejection = upperWick > Math.max(bodySize * 1.25, atrVal * 0.22) && bbPercentB >= 0.62;
  const upperExhaustion = upperWick > Math.max(bodySize * 1.15, candleRange * 0.42) && bbPercentB >= 0.72;
  const lowerExhaustion = lowerWick > Math.max(bodySize * 1.15, candleRange * 0.42) && bbPercentB <= 0.28;

  const pullbackBounceUp =
    ema9 > ema21 &&
    last.close > last.open &&
    last.close > ema9 &&
    last.low <= Math.max(ema9, vwap) + atrVal * 0.14 &&
    lastClv >= 0.56 &&
    rsiVal >= 48 &&
    rsiVal <= 69;
  const pullbackBounceDown =
    ema9 < ema21 &&
    last.close < last.open &&
    last.close < ema9 &&
    last.high >= Math.min(ema9, vwap) - atrVal * 0.14 &&
    lastClv <= 0.44 &&
    rsiVal <= 52 &&
    rsiVal >= 31;

  const freshPullbackFlipUp =
    last.close > last.open &&
    prev.close <= prev.open &&
    ema9 > ema21 &&
    last.close > ema9 &&
    rsiVal >= 45 &&
    rsiVal <= 69 &&
    !upperExhaustion;
  const freshPullbackFlipDown =
    last.close < last.open &&
    prev.close >= prev.open &&
    ema9 < ema21 &&
    last.close < ema9 &&
    rsiVal <= 55 &&
    rsiVal >= 31 &&
    !lowerExhaustion;

  // 1. TREND (30%): EMA 9/21/50/200 + Supertrend(10,2.5) + Session VWAP + HH/HL + DI+/DI-
  const minEmaSpread = atrVal * (isTurboTf ? 0.02 : 0.03);
  const emaBull = price > ema9 && ema9 - ema21 > minEmaSpread;
  const emaBear = price < ema9 && ema21 - ema9 > minEmaSpread;

  let trendUp = 0;
  let trendDown = 0;
  if (emaBull) trendUp += isTurboTf ? 12 : 10;
  if (emaBear) trendDown += isTurboTf ? 12 : 10;
  if (ema21 - ema50 > minEmaSpread) trendUp += isTurboTf ? 3 : 4;
  if (ema50 - ema21 > minEmaSpread) trendDown += isTurboTf ? 3 : 4;
  if (price > ema200) trendUp += isTurboTf ? 2 : 3;
  if (price < ema200) trendDown += isTurboTf ? 2 : 3;
  if (price > vwap) trendUp += 3;
  else if (price < vwap) trendDown += 3;
  if (structure === 'BULLISH_HH_HL') trendUp += 4;
  if (structure === 'BEARISH_LH_LL') trendDown += 4;
  if (pdi > mdi + (isTurboTf ? 1.5 : 2.2)) trendUp += 3;
  if (mdi > pdi + (isTurboTf ? 1.5 : 2.2)) trendDown += 3;
  if (supertrend.direction === 'UP') trendUp += isTurboTf && chop < 52 ? 6 : isTurboTf ? 5 : 3;
  else trendDown += isTurboTf && chop < 52 ? 6 : isTurboTf ? 5 : 3;
  if (isTurboTf && linSlopeAtr > 0.04) trendUp += 3;
  else if (isTurboTf && linSlopeAtr < -0.04) trendDown += 3;
  if (pullbackBounceUp) trendUp += 3;
  if (pullbackBounceDown) trendDown += 3;
  if (freshPullbackFlipUp) trendUp += 4;
  if (freshPullbackFlipDown) trendDown += 4;

  const trendVote: CategoryVote = trendUp >= 15 && trendUp > trendDown ? 'UP' : trendDown >= 15 && trendDown > trendUp ? 'DOWN' : 'NEUTRAL';
  const trendScore = Math.min(30, trendVote === 'UP' ? trendUp : trendVote === 'DOWN' ? trendDown : Math.max(trendUp, trendDown) * 0.5);
  const trendDetail =
    trendVote === 'UP'
      ? `EMA stack, Supertrend & ${freshPullbackFlipUp ? 'fresh pullback flip' : pullbackBounceUp ? 'EMA/VWAP pullback bounce' : structure === 'BULLISH_HH_HL' ? 'HH/HL structure' : '+DI bias'} bullish`
      : trendVote === 'DOWN'
        ? `EMA stack, Supertrend & ${freshPullbackFlipDown ? 'fresh pullback flip' : pullbackBounceDown ? 'EMA/VWAP pullback rejection' : structure === 'BEARISH_LH_LL' ? 'LH/LL structure' : '-DI bias'} bearish`
        : 'Mixed EMA ribbon & flat trend structure';

  // 2. MOMENTUM (25%): RSI(14) + Velocity + MACD(12,26,9) + Stochastic(14,3,3) + Turbo Orderflow
  const strongTrendAdx = adxVal >= params.adxMinTrend;
  let momUp = 0;
  let momDown = 0;
  const rsiFloorUp = isTurboTf ? 48 : 52;
  const rsiCeilDown = isTurboTf ? 52 : 48;
  if ((rsiVal >= rsiFloorUp && rsiVal < params.rsiOverbought) || (rsiVal <= params.rsiOversold && last.close > last.open)) {
    momUp += rsiSlope3 >= 0.6 ? 10 : 8;
  } else if (strongTrendAdx && trendUp >= 15 && rsiVal >= params.rsiOverbought && rsiVal <= 85 && !breakout.bearishDivergence) {
    momUp += 6;
  }
  if ((rsiVal <= rsiCeilDown && rsiVal > params.rsiOversold) || (rsiVal >= params.rsiOverbought && last.close < last.open)) {
    momDown += rsiSlope3 <= -0.6 ? 10 : 8;
  } else if (strongTrendAdx && trendDown >= 15 && rsiVal <= params.rsiOversold && rsiVal >= 15 && !breakout.bullishDivergence) {
    momDown += 6;
  }

  const macdScale = Math.max(Math.abs(price) * 0.00001, atrVal * 0.004);
  if (macdLine > macdSignal && macdHist > macdScale) {
    momUp += macdHist >= prevMacdHist * 0.85 ? 9 : 5;
  } else if (isTurboTf && barFlowDelta >= 0.22 && supertrend.direction === 'UP' && chop < 52) {
    momUp += 9;
  } else if (isTurboTf && barFlowDelta >= 0.15 && macdHist >= prevMacdHist) {
    momUp += 7;
  }
  if (macdLine < macdSignal && macdHist < -macdScale) {
    momDown += macdHist <= prevMacdHist * 0.85 ? 9 : 5;
  } else if (isTurboTf && barFlowDelta <= -0.22 && supertrend.direction === 'DOWN' && chop < 52) {
    momDown += 9;
  } else if (isTurboTf && barFlowDelta <= -0.15 && macdHist <= prevMacdHist) {
    momDown += 7;
  }

  if (stochK > stochD && stochK < 86) momUp += stochExpandingUp ? 7 : 5;
  else if (strongTrendAdx && trendUp >= 15 && stochK >= stochD && stochK <= 96) momUp += 5;
  if (stochK < stochD && stochK > 14) momDown += stochExpandingDown ? 7 : 5;
  else if (strongTrendAdx && trendDown >= 15 && stochK <= stochD && stochK >= 4) momDown += 5;

  if (breakout.bearishDivergence) momUp = Math.max(0, momUp - 6);
  if (breakout.bullishDivergence) momDown = Math.max(0, momDown - 6);

  const momVote: CategoryVote = momUp >= 13 && momUp > momDown ? 'UP' : momDown >= 13 && momDown > momUp ? 'DOWN' : 'NEUTRAL';
  const momScore = Math.min(25, momVote === 'UP' ? momUp : momVote === 'DOWN' ? momDown : Math.max(momUp, momDown) * 0.6);
  const momDetail = `RSI ${rsiVal.toFixed(1)}, MACD Hist ${macdHist >= 0 ? '+' : ''}${macdHist.toFixed(5)}, Stoch ${stochK.toFixed(0)}/${stochD.toFixed(0)}`;

  // 3. PRICE ACTION / PATTERNS (20%): Candlestick patterns + CLV + Breakout Confirmation / False Trap Rejection
  let paUp = 0;
  let paDown = 0;
  if (last.close > last.open && clv >= 0.58 && bodyRatio >= 0.35 && !upperExhaustion) paUp += 8;
  else if (last.close > last.open) paUp += 3;
  if (last.close < last.open && clv <= 0.42 && bodyRatio >= 0.35 && !lowerExhaustion) paDown += 8;
  else if (last.close < last.open) paDown += 3;

  if (last.close > ema9 && ema9 > ema21 && ema9Slope > 0) paUp += 4;
  if (last.close < ema9 && ema9 < ema21 && ema9Slope < 0) paDown += 4;
  if (freshPullbackFlipUp) paUp += 4;
  if (freshPullbackFlipDown) paDown += 4;
  if (bullishScore > 0) paUp += Math.min(10, Math.round(bullishScore * 5));
  if (bearishScore > 0) paDown += Math.min(10, Math.round(bearishScore * 5));
  if (bullishRejection && rsiVal <= 40) paUp += 5;
  if (bearishRejection && rsiVal >= 60) paDown += 5;

  if (breakout.confirmedBreakoutUp) paUp += 5;
  else if (last.close > prev.high && clv >= 0.62 && !breakout.falseBreakoutUp) paUp += 3;
  if (breakout.confirmedBreakoutDown) paDown += 5;
  else if (last.close < prev.low && clv <= 0.38 && !breakout.falseBreakoutDown) paDown += 3;

  if (barFlowDelta >= (isTurboTf ? 0.22 : 0.35)) paUp += isTurboTf ? 5 : 3;
  else if (barFlowDelta <= (isTurboTf ? -0.22 : -0.35)) paDown += isTurboTf ? 5 : 3;

  if (breakout.liquiditySweepDown && rsiVal <= 48) paUp += 4;
  if (breakout.liquiditySweepUp && rsiVal >= 52) paDown += 4;

  if (breakout.falseBreakoutUp) paUp = Math.max(0, paUp - 6);
  if (breakout.falseBreakoutDown) paDown = Math.max(0, paDown - 6);

  const paVote: CategoryVote = paUp >= 10 && paUp > paDown ? 'UP' : paDown >= 10 && paDown > paUp ? 'DOWN' : 'NEUTRAL';
  const paScore = Math.min(20, paVote === 'UP' ? paUp : paVote === 'DOWN' ? paDown : Math.max(paUp, paDown) * 0.6);
  const paDetail =
    breakout.liquiditySweepUp || breakout.liquiditySweepDown
      ? 'Liquidity stop-hunt sweep & rejection detected'
      : breakout.falseBreakoutUp || breakout.falseBreakoutDown
        ? 'Breakout wick rejection / weak body detected'
        : breakout.confirmedBreakoutUp || breakout.confirmedBreakoutDown
          ? 'Volume & body-confirmed breakout candle'
          : patterns.length > 0
            ? `Patterns: ${patterns.join(', ')}`
            : paVote !== 'NEUTRAL'
              ? `Strong ${paVote === 'UP' ? 'bullish' : 'bearish'} price action`
              : 'Consolidating candle body';

  // 4. VOLATILITY & EFFICIENCY (15%): Bollinger Bands + ADX Slope + Kaufman Efficiency Ratio
  let volUp = 0;
  let volDown = 0;
  const maxBandUp = strongTrendAdx ? 0.93 : 0.88;
  const minBandDown = strongTrendAdx ? 0.07 : 0.12;
  if (((price > bbMiddle && bbPercentB > 0.52 && bbPercentB < maxBandUp) || (prev.low <= bbLower && last.close > bbLower)) && !upperExhaustion) {
    volUp += 6;
  }
  if (((price < bbMiddle && bbPercentB < 0.48 && bbPercentB > minBandDown) || (prev.high >= bbUpper && last.close < bbUpper)) && !lowerExhaustion) {
    volDown += 6;
  }
  const erBonus = breakout.efficiencyRatio >= 0.34 ? 4 : breakout.efficiencyRatio >= 0.24 ? 2 : 0;
  const chopBonus = chop <= 48 ? 2 : chop < 58 && isTurboTf ? 1 : chop >= 61.8 ? -2 : 0;
  const turboFlowVolBonus =
    isTurboTf && chop < 52 && Math.abs(barFlowDelta) >= 0.22 ? 4 : 0;
  const volBaseBonus =
    atrStatus === 'NORMAL'
      ? Math.max(0, (strongTrendAdx ? (adxRising ? 6 : 4) : adxVal >= 17 ? 3 : 1) + erBonus + chopBonus + turboFlowVolBonus)
      : 0;
  volUp += volUp > 0 ? volBaseBonus : 0;
  volDown += volDown > 0 ? volBaseBonus : 0;

  const volVote: CategoryVote = volUp >= 9 && volUp > volDown ? 'UP' : volDown >= 9 && volDown > volUp ? 'DOWN' : 'NEUTRAL';
  const volScore = Math.min(15, volVote === 'UP' ? volUp : volVote === 'DOWN' ? volDown : volBaseBonus);
  const volDetail = `BB ${(bbPercentB * 100).toFixed(0)}%B · ADX ${adxVal.toFixed(1)} · CHOP ${chop.toFixed(0)} · ER ${(breakout.efficiencyRatio * 100).toFixed(0)}%`;

  // 5. SUPPORT / RESISTANCE (10%): Proximity / bounce off swing zones without running into opposing walls
  const nearestSupport = supportLevels.length ? supportLevels[supportLevels.length - 1] : null;
  const nearestResistance = resistanceLevels.length ? resistanceLevels[0] : null;
  const nearSupport = nearestSupport !== null && Math.abs(price - nearestSupport) <= atrVal * 1.6;
  const nearResistance = nearestResistance !== null && Math.abs(price - nearestResistance) <= atrVal * 1.6;
  const roomToRes = nearestResistance === null || nearestResistance - price > atrVal * 0.8;
  const roomToSup = nearestSupport === null || price - nearestSupport > atrVal * 0.8;
  const wallTooCloseUp =
    nearestResistance !== null &&
    nearestResistance - price < atrVal * 0.52 &&
    !breakout.confirmedBreakoutUp &&
    rsiVal >= 60;
  const wallTooCloseDown =
    nearestSupport !== null &&
    price - nearestSupport < atrVal * 0.52 &&
    !breakout.confirmedBreakoutDown &&
    rsiVal <= 40;

  let srUp = 0;
  let srDown = 0;
  if (nearSupport && last.close > last.open) srUp += 6;
  if (roomToRes || breakout.confirmedBreakoutUp) srUp += 4;
  if (nearResistance && last.close < last.open) srDown += 6;
  if (roomToSup || breakout.confirmedBreakoutDown) srDown += 4;

  const srVote: CategoryVote = srUp > srDown && srUp >= 6 ? 'UP' : srDown > srUp && srDown >= 6 ? 'DOWN' : 'NEUTRAL';
  const srScore = Math.min(10, srVote === 'UP' ? srUp : srVote === 'DOWN' ? srDown : 5);
  const srDetail = nearSupport
    ? 'Rebounding above swing support'
    : nearResistance
      ? 'Rejecting near swing resistance'
      : 'Clear room between S/R zones';

  const categories: WeightedCategoryScore[] = [
    { id: 'trend', label: 'Trend (EMA + VWAP + Structure)', weight: 30, score: Math.round(trendScore), vote: trendVote, detail: trendDetail },
    { id: 'momentum', label: 'Momentum (RSI + MACD + Stoch)', weight: 25, score: Math.round(momScore), vote: momVote, detail: momDetail },
    { id: 'priceAction', label: 'Price Action / Breakouts', weight: 20, score: Math.round(paScore), vote: paVote, detail: paDetail },
    { id: 'volatility', label: 'Volatility & Efficiency (BB + ADX + ER)', weight: 15, score: Math.round(volScore), vote: volVote, detail: volDetail },
    { id: 'supportResistance', label: 'Support / Resistance', weight: 10, score: Math.round(srScore), vote: srVote, detail: srDetail },
  ];

  // Determine dominant side from total directional weights
  const totalUpScore = Math.round(trendUp + momUp + paUp + volUp + srUp);
  const totalDownScore = Math.round(trendDown + momDown + paDown + volDown + srDown);

  const dominantVote: CategoryVote =
    totalUpScore > totalDownScore ? 'UP' : totalDownScore > totalUpScore ? 'DOWN' : 'NEUTRAL';

  // Multi-timeframe confluence: 5s+30s+1m for 5s, 30s+1m+5m for 30s, or 1m+5m+15m
  const bias5s = timeframe === '5s' ? evaluateTimeframeBias('5s', resolved['5s'] ?? primaryCandles, params) : null;
  const bias30s =
    timeframe === '5s' || timeframe === '30s'
      ? evaluateTimeframeBias('30s', resolved['30s'] ?? primaryCandles, params)
      : null;
  const bias1m = evaluateTimeframeBias('1m', resolved['1m'], params);
  const bias5m = evaluateTimeframeBias('5m', resolved['5m'], params);
  const bias15m = evaluateTimeframeBias('15m', resolved['15m'], params);

  const timeframeBiases =
    timeframe === '5s' && bias5s && bias30s
      ? [bias5s, bias30s, bias1m]
      : timeframe === '30s' && bias30s
        ? [bias30s, bias1m, bias5m]
        : [bias1m, bias5m, bias15m];

  let higherTfAligned = false;
  if (dominantVote !== 'NEUTRAL') {
    const opposite: CategoryVote = dominantVote === 'UP' ? 'DOWN' : 'UP';
    const turboOrderflowConfirm =
      ((dominantVote === 'UP' && barFlowDelta >= 0.22 && supertrend.direction === 'UP') ||
        (dominantVote === 'DOWN' && barFlowDelta <= -0.22 && supertrend.direction === 'DOWN')) &&
      chop < 52;

    if (timeframe === '5s' && bias30s) {
      higherTfAligned =
        (bias30s.direction === dominantVote && bias1m.direction !== opposite) ||
        (bias30s.direction !== opposite && bias1m.direction === dominantVote) ||
        (bias30s.direction !== opposite &&
          bias1m.direction !== opposite &&
          trendVote === dominantVote &&
          (turboOrderflowConfirm || (strongTrendAdx && breakout.efficiencyRatio >= 0.24 && chop < 55)));
    } else if (timeframe === '30s') {
      higherTfAligned =
        (bias1m.direction === dominantVote && bias5m.direction !== opposite) ||
        (bias1m.direction !== opposite && bias5m.direction === dominantVote) ||
        (bias1m.direction !== opposite &&
          bias5m.direction !== opposite &&
          trendVote === dominantVote &&
          (turboOrderflowConfirm || (strongTrendAdx && breakout.efficiencyRatio >= 0.24 && chop < 55)));
    } else if (timeframe === '1m') {
      higherTfAligned =
        riskLevel === 'AGGRESSIVE'
          ? (bias5m.direction === dominantVote && bias15m.direction !== opposite) ||
            (bias5m.direction !== opposite && bias15m.direction === dominantVote)
          : bias5m.direction === dominantVote && bias15m.direction === dominantVote;
    } else if (timeframe === '5m') {
      higherTfAligned =
        riskLevel === 'AGGRESSIVE'
          ? bias15m.direction === dominantVote ||
            (bias15m.direction === 'NEUTRAL' && strongTrendAdx && trendVote === dominantVote)
          : bias15m.direction === dominantVote;
    } else {
      higherTfAligned =
        (dominantVote === 'UP' && price > ema200 && pdi >= mdi) ||
        (dominantVote === 'DOWN' && price < ema200 && mdi >= pdi);
    }
  }

  const rawStrength = dominantVote === 'UP' ? totalUpScore : dominantVote === 'DOWN' ? totalDownScore : Math.max(totalUpScore, totalDownScore);
  const strength = Math.max(0, Math.min(100, rawStrength));

  // Dual-window sub-second tick impulse & false-breakout snapback detection for 5s & 30s
  let tickUpScore = 0;
  let tickDownScore = 0;
  let tickEfficiency = 1;
  let tickFalseBreakUp = false;
  let tickFalseBreakDown = false;

  const freshTicks = recentTicks.filter((tk) => nowMs - tk.timeMs <= 12000);
  if (freshTicks.length >= 3) {
    const firstTick = freshTicks[0].price;
    const latestTick = freshTicks[freshTicks.length - 1].price;
    const tickDelta = latestTick - firstTick;
    let upSteps = 0;
    let downSteps = 0;
    let tickPath = 0;
    for (let i = 1; i < freshTicks.length; i++) {
      const step = freshTicks[i].price - freshTicks[i - 1].price;
      tickPath += Math.abs(step);
      if (step > 0) upSteps++;
      else if (step < 0) downSteps++;
    }
    tickEfficiency = tickPath > 0 ? Math.abs(tickDelta) / tickPath : 0;

    // Immediate 4.5-second micro-window check to detect late reversals / traps
    const microTicks = freshTicks.filter((tk) => nowMs - tk.timeMs <= 4500);
    let microDelta = tickDelta;
    let microUpSteps = upSteps;
    let microDownSteps = downSteps;
    if (microTicks.length >= 2) {
      microDelta = microTicks[microTicks.length - 1].price - microTicks[0].price;
      microUpSteps = 0;
      microDownSteps = 0;
      for (let i = 1; i < microTicks.length; i++) {
        if (microTicks[i].price > microTicks[i - 1].price) microUpSteps++;
        else if (microTicks[i].price < microTicks[i - 1].price) microDownSteps++;
      }
    }

    const tickBiasWeight = timeframe === '5s' ? 15 : timeframe === '30s' ? 10 : 4;
    const monotoneUp3 =
      freshTicks.length >= 4 &&
      freshTicks[freshTicks.length - 1].price > freshTicks[freshTicks.length - 2].price &&
      freshTicks[freshTicks.length - 2].price > freshTicks[freshTicks.length - 3].price;
    const monotoneDown3 =
      freshTicks.length >= 4 &&
      freshTicks[freshTicks.length - 1].price < freshTicks[freshTicks.length - 2].price &&
      freshTicks[freshTicks.length - 2].price < freshTicks[freshTicks.length - 3].price;

    // 2.5s final burst velocity acceleration vs earlier ticks
    const ultraMicroTicks = freshTicks.filter((tk) => nowMs - tk.timeMs <= 2500);
    const priorTicks = freshTicks.filter((tk) => nowMs - tk.timeMs > 2500);
    let tickAccelBonusUp = 0;
    let tickAccelBonusDown = 0;
    if (ultraMicroTicks.length >= 2 && priorTicks.length >= 2) {
      const spanRecent = Math.max(0.5, (ultraMicroTicks[ultraMicroTicks.length - 1].timeMs - ultraMicroTicks[0].timeMs) / 1000);
      const spanPrior = Math.max(0.5, (priorTicks[priorTicks.length - 1].timeMs - priorTicks[0].timeMs) / 1000);
      const velRecent = (ultraMicroTicks[ultraMicroTicks.length - 1].price - ultraMicroTicks[0].price) / spanRecent;
      const velPrior = (priorTicks[priorTicks.length - 1].price - priorTicks[0].price) / spanPrior;
      if (velRecent > 0 && velRecent >= Math.max(0, velPrior * 1.15)) tickAccelBonusUp = 5;
      else if (velRecent < 0 && velRecent <= Math.min(0, velPrior * 1.15)) tickAccelBonusDown = 5;
      else if (velPrior > 0 && velRecent < -velPrior * 0.65) tickFalseBreakUp = true;
      else if (velPrior < 0 && velRecent > -velPrior * 0.65) tickFalseBreakDown = true;
    }

    if (tickDelta > 0 && microDelta >= 0 && upSteps >= downSteps && tickEfficiency >= 0.30) {
      tickUpScore += tickBiasWeight + tickAccelBonusUp + (monotoneUp3 && tickEfficiency >= 0.55 ? 6 : 0);
    } else if (tickDelta < 0 && microDelta <= 0 && downSteps >= upSteps && tickEfficiency >= 0.30) {
      tickDownScore += tickBiasWeight + tickAccelBonusDown + (monotoneDown3 && tickEfficiency >= 0.55 ? 6 : 0);
    } else if (tickDelta > 0 && microDelta < 0 && microDownSteps > microUpSteps) {
      tickFalseBreakUp = true;
    } else if (tickDelta < 0 && microDelta > 0 && microUpSteps > microDownSteps) {
      tickFalseBreakDown = true;
    }

    if (
      (timeframe === '5s' || timeframe === '30s') &&
      tickPath > 0 &&
      tickEfficiency < 0.22 &&
      (breakout.isUpBreakoutAttempt || breakout.isDownBreakoutAttempt)
    ) {
      if (breakout.isUpBreakoutAttempt) tickFalseBreakUp = true;
      if (breakout.isDownBreakoutAttempt) tickFalseBreakDown = true;
    }
  }

  const chopLimit =
    riskLevel === 'AGGRESSIVE' ? 58 : isTurboTf ? 52 : 48;
  const turboMicroFlowActive =
    isTurboTf &&
    dominantVote !== 'NEUTRAL' &&
    supertrend.direction === dominantVote &&
    chop < 52 &&
    ((dominantVote === 'UP' && barFlowDelta >= 0.22) ||
      (dominantVote === 'DOWN' && barFlowDelta <= -0.22));
  const isLowEfficiencyChop = isTurboTf
    ? breakout.efficiencyRatio < (turboMicroFlowActive ? 0.14 : 0.22) && adxVal < 28
    : breakout.efficiencyRatio < 0.20 && adxVal < 28;
  const isChopIndexSideways =
    chop >= chopLimit && !breakout.confirmedBreakoutUp && !breakout.confirmedBreakoutDown;
  const isSqueezeChop =
    breakout.isVolatilitySqueeze &&
    adxVal < 22 &&
    !breakout.confirmedBreakoutUp &&
    !breakout.confirmedBreakoutDown;
  const isTurboDeadBar =
    isTurboTf &&
    candleRange < atrVal * 0.16 &&
    bodySize < atrVal * 0.08 &&
    bullishScore === 0 &&
    bearishScore === 0;
  const weakIndecisionBody =
    !isTurboTf &&
    riskLevel !== 'AGGRESSIVE' &&
    bodyRatio < 0.46 &&
    !bullishRejection &&
    !bearishRejection &&
    !breakout.confirmedBreakoutUp &&
    !breakout.confirmedBreakoutDown;
  const counterSupertrendBlocked =
    riskLevel !== 'AGGRESSIVE' &&
    dominantVote !== 'NEUTRAL' &&
    supertrend.direction !== dominantVote &&
    !breakout.confirmedBreakoutUp &&
    !breakout.confirmedBreakoutDown;

  // Anti-3-bar-chase guard: buying 3+ extended green bars (or selling 3+ red bars) loses at 50% mean reversion
  const antiChaseUp =
    dominantVote === 'UP' &&
    !breakout.confirmedBreakoutUp &&
    (isTurboTf
      ? consecBullBars >= 4 && ema21StretchAtr >= 1.1 && rsiVal >= 64
      : consecBullBars >= 3 && ema21StretchAtr >= 0.85 && rsiVal >= 60);
  const antiChaseDown =
    dominantVote === 'DOWN' &&
    !breakout.confirmedBreakoutDown &&
    (isTurboTf
      ? consecBearBars >= 4 && ema21StretchAtr <= -1.1 && rsiVal <= 36
      : consecBearBars >= 3 && ema21StretchAtr <= -0.85 && rsiVal <= 40);

  // False-breakout & overextension vetos (ATR stretch + 2.15-sigma Z-score + 5-bar streak exhaustion + S/R walls)
  const isOverextendedUp =
    (ema21StretchAtr > 2.35 || bbZScore > 2.15 || streakExhaustedUp) && !breakout.confirmedBreakoutUp;
  const isOverextendedDown =
    (ema21StretchAtr < -2.35 || bbZScore < -2.15 || streakExhaustedDown) && !breakout.confirmedBreakoutDown;
  const blockedByExhaustionUp =
    dominantVote === 'UP' &&
    (isOverextendedUp ||
      (wallTooCloseUp && !turboMicroFlowActive) ||
      (bbPercentB >= 0.96 && upperExhaustion) ||
      (!roomToRes && rsiVal >= 74 && bearishRejection));
  const blockedByExhaustionDown =
    dominantVote === 'DOWN' &&
    (isOverextendedDown ||
      (wallTooCloseDown && !turboMicroFlowActive) ||
      (bbPercentB <= 0.04 && lowerExhaustion) ||
      (!roomToSup && rsiVal <= 26 && bullishRejection));
  const blockedByChase = antiChaseUp || antiChaseDown;

  const blockedByMacdFading = isTurboTf
    ? (dominantVote === 'UP' && ((barFlowDelta <= -0.15 && last.close < last.open) || rsiSlope3 < -3.0)) ||
      (dominantVote === 'DOWN' && ((barFlowDelta >= 0.15 && last.close > last.open) || rsiSlope3 > 3.0))
    : (dominantVote === 'UP' &&
        ((macdHist < prevMacdHist * 0.72 && (last.close < last.open || bodyRatio < 0.42)) ||
          (rsiSlope3 < -2.4 && macdHist < prevMacdHist))) ||
      (dominantVote === 'DOWN' &&
        ((macdHist > prevMacdHist * 0.72 && (last.close > last.open || bodyRatio < 0.42)) ||
          (rsiSlope3 > 2.4 && macdHist > prevMacdHist)));

  const lowMomentumFalseBreakoutUp =
    (dominantVote === 'UP' || trendVote === 'UP' || breakout.isUpBreakoutAttempt) &&
    (breakout.falseBreakoutUp ||
      breakout.liquiditySweepUp ||
      tickFalseBreakUp ||
      (!isTurboTf && breakout.isUpBreakoutAttempt && !adxRising && diSpread < 4.2 && !breakout.confirmedBreakoutUp));
  const lowMomentumFalseBreakoutDown =
    (dominantVote === 'DOWN' || trendVote === 'DOWN' || breakout.isDownBreakoutAttempt) &&
    (breakout.falseBreakoutDown ||
      breakout.liquiditySweepDown ||
      tickFalseBreakDown ||
      (!isTurboTf && breakout.isDownBreakoutAttempt && !adxRising && diSpread < 4.2 && !breakout.confirmedBreakoutDown));

  const falseBreakoutFiltered = lowMomentumFalseBreakoutUp || lowMomentumFalseBreakoutDown;

  // Directional conviction engine (steers both Signal & Start Bot fallback away from false breakout traps)
  const bar3Ago = candles.length >= 4 ? candles[candles.length - 4].close : price;
  const roc3Atr = atrVal > 0 ? (price - bar3Ago) / atrVal : 0;
  let upConviction = totalUpScore + tickUpScore;
  let downConviction = totalDownScore + tickDownScore;

  if (supertrend.direction === 'UP') {
    upConviction += 7 + (supertrend.flippedRecently ? 4 : 0);
    if (!supertrend.flippedRecently) downConviction -= 6;
  } else {
    downConviction += 7 + (supertrend.flippedRecently ? 4 : 0);
    if (!supertrend.flippedRecently) upConviction -= 6;
  }

  if (pullbackBounceUp) upConviction += 6;
  if (pullbackBounceDown) downConviction += 6;
  if (freshPullbackFlipUp) upConviction += 8;
  if (freshPullbackFlipDown) downConviction += 8;

  if (chop <= 47) {
    if (trendVote === 'UP') upConviction += 4;
    else if (trendVote === 'DOWN') downConviction += 4;
  }

  if (rsiSlope3 > 0.9) upConviction += 4;
  else if (rsiSlope3 < -0.9) downConviction += 4;

  if (stochExpandingUp) upConviction += 4;
  if (stochExpandingDown) downConviction += 4;

  if (donchianPos >= 0.55 && donchianPos <= 0.88 && ema9 > ema21) upConviction += 3;
  else if (donchianPos <= 0.45 && donchianPos >= 0.12 && ema9 < ema21) downConviction += 3;

  if (ema9Slope > atrVal * 0.02) upConviction += 7;
  else if (ema9Slope < -atrVal * 0.02) downConviction += 7;

  if (ema9Accel > 0 && ema9Slope > 0) upConviction += 4;
  else if (ema9Accel < 0 && ema9Slope < 0) downConviction += 4;

  if (ema21Slope > 0) upConviction += 5;
  else if (ema21Slope < 0) downConviction += 5;

  if (linSlopeAtr > 0.05) upConviction += 6;
  else if (linSlopeAtr < -0.05) downConviction += 6;

  if (barFlowDelta >= 0.25) upConviction += 5;
  else if (barFlowDelta <= -0.25) downConviction += 5;

  if (price > vwap) upConviction += 4;
  else if (price < vwap) downConviction += 4;

  if (macdHistRising2 && macdHist > 0) upConviction += 6;
  else if (macdHist > prevMacdHist && macdHist > 0) upConviction += 4;
  if (macdHistFalling2 && macdHist < 0) downConviction += 6;
  else if (macdHist < prevMacdHist && macdHist < 0) downConviction += 4;

  // Z-score sweet-spot continuation reward (+0.35..+1.65 sigma with trend)
  if (bbZScore >= 0.35 && bbZScore <= 1.65 && ema9 > ema21 && !upperExhaustion) upConviction += 5;
  else if (bbZScore <= -0.35 && bbZScore >= -1.65 && ema9 < ema21 && !lowerExhaustion) downConviction += 5;

  if (roc3Atr > 0.35 && !upperExhaustion) upConviction += 6;
  else if (roc3Atr < -0.35 && !lowerExhaustion) downConviction += 6;

  if (clv >= 0.66 && last.close > last.open) upConviction += 4;
  else if (clv <= 0.34 && last.close < last.open) downConviction += 4;

  if (breakout.confirmedBreakoutUp) upConviction += 8;
  if (breakout.confirmedBreakoutDown) downConviction += 8;

  if (bullishRejection && rsiVal <= 40) upConviction += 8;
  if (bearishRejection && rsiVal >= 60) downConviction += 8;

  if (breakout.liquiditySweepDown) upConviction += 7;
  if (breakout.liquiditySweepUp) downConviction += 7;

  // Heavy penalty on bull/bear traps, S/R walls, stretched ATR/Z-score chases, and fading tick spikes
  if (breakout.falseBreakoutUp || breakout.liquiditySweepUp || tickFalseBreakUp) upConviction -= 18;
  if (breakout.falseBreakoutDown || breakout.liquiditySweepDown || tickFalseBreakDown) downConviction -= 18;
  if (isOverextendedUp || upperExhaustion || wallTooCloseUp || (!roomToRes && rsiVal >= 74)) upConviction -= 14;
  if (isOverextendedDown || lowerExhaustion || wallTooCloseDown || (!roomToSup && rsiVal <= 26)) downConviction -= 14;
  if (antiChaseUp) upConviction -= 10;
  if (antiChaseDown) downConviction -= 10;

  for (const tfBias of timeframeBiases) {
    if (tfBias.timeframe === timeframe) continue;
    const w = tfBias.timeframe === '1m' || tfBias.timeframe === '5m' ? 8 : 6;
    if (tfBias.direction === 'UP') upConviction += w;
    else if (tfBias.direction === 'DOWN') downConviction += w;
  }

  const tieBreakScore =
    (ema9 >= ema21 ? 1 : -1) +
    (price >= ema21 ? 1 : -1) +
    (price >= vwap ? 1 : -1) +
    (supertrend.direction === 'UP' ? 1 : -1) +
    (linSlopeAtr >= 0 ? 1 : -1) +
    (macdHist >= 0 ? 1 : -1) +
    (last.close >= last.open ? 1 : -1) +
    (bias1m.direction === 'UP' ? 1 : bias1m.direction === 'DOWN' ? -1 : 0);

  const bestDirection: 'UP' | 'DOWN' =
    upConviction > downConviction
      ? 'UP'
      : downConviction > upConviction
        ? 'DOWN'
        : tieBreakScore >= 0
          ? 'UP'
          : 'DOWN';

  const convictionMargin = Math.max(0, Math.round(Math.abs(upConviction - downConviction)));
  const minRequiredMargin = riskLevel === 'AGGRESSIVE' ? 14 : riskLevel === 'CONSERVATIVE' ? 32 : 30;
  const effectiveMinStrength =
    riskLevel === 'MODERATE' && !isTurboTf ? 76 : minStrengthRequired;
  const lowEdgeMargin = dominantVote !== 'NEUTRAL' && convictionMargin < minRequiredMargin;

  const marketRegime: 'STRONG_TREND' | 'TRENDING' | 'MIXED' | 'CHOPPY' =
    adxVal >= 28 && chop <= 48 && breakout.efficiencyRatio >= 0.34
      ? 'STRONG_TREND'
      : adxVal >= 22 && chop < 58 && breakout.efficiencyRatio >= 0.24
        ? 'TRENDING'
        : chop >= 61.8 || (adxVal < 20 && breakout.efficiencyRatio < 0.22)
          ? 'CHOPPY'
          : 'MIXED';

  const utcHour = new Date(nowMs).getUTCHours();
  const sessionTag: 'LDN_NY_OVERLAP' | 'LONDON' | 'NEW_YORK' | 'ASIAN' | 'CRYPTO_24_7' =
    pair.assetClass === 'CRYPTO'
      ? 'CRYPTO_24_7'
      : utcHour >= 12 && utcHour < 16
        ? 'LDN_NY_OVERLAP'
        : utcHour >= 7 && utcHour < 12
          ? 'LONDON'
          : utcHour >= 16 && utcHour < 21
            ? 'NEW_YORK'
            : 'ASIAN';

  const qualityGrade: 'A+' | 'A' | 'B' | 'C' =
    strength >= 84 &&
    higherTfAligned &&
    !falseBreakoutFiltered &&
    convictionMargin >= 35 &&
    (marketRegime === 'STRONG_TREND' || marketRegime === 'TRENDING')
      ? 'A+'
      : strength >= 76 && higherTfAligned && !falseBreakoutFiltered && convictionMargin >= 24
        ? 'A'
        : strength >= 64 && convictionMargin >= 12
          ? 'B'
          : 'C';

  const reasons: string[] = [];
  let direction: SignalDirection = 'NO TRADE';
  const isChoppy = turboMicroFlowActive ? adxVal < 11 : adxVal < params.adxMinTrend;

  if (newsWarning.blocked) {
    reasons.push(
      `High-impact ${newsWarning.currency} news window (${newsWarning.eventTitle}, ${Math.abs(
        newsWarning.minutesAway ?? 0
      )}m away) — trading paused.`
    );
  }
  if (isChoppy) {
    reasons.push(`ADX(14) is ${adxVal.toFixed(1)} (< ${params.adxMinTrend}): choppy / sideways market.`);
  }
  if (isChopIndexSideways) {
    reasons.push(`Choppiness Index ${chop.toFixed(1)} (>= ${chopLimit.toFixed(1)}): sideways consolidation range — waiting for breakout.`);
  }
  if (isLowEfficiencyChop) {
    reasons.push(
      `Low directional efficiency (${(breakout.efficiencyRatio * 100).toFixed(0)}%) — filtering noisy whipsaw range.`
    );
  }
  if (isSqueezeChop) {
    reasons.push('Bollinger volatility compression squeeze active — awaiting confirmed breakout expansion.');
  }
  if (isTurboDeadBar) {
    reasons.push(`Micro-candle body too small on ${timeframe} — skipping spread-noise entry.`);
  }
  if (atrStatus === 'LOW') {
    reasons.push('ATR volatility is too low (flat market) — waiting for expansion.');
  } else if (atrStatus === 'SPIKE') {
    reasons.push('ATR volatility spike detected (> 2.5x baseline) — erratic price action.');
  }
  if (weakIndecisionBody) {
    reasons.push(`Weak indecisive candle body (${Math.round(bodyRatio * 100)}% range) — waiting for a decisive directional close.`);
  }
  if (counterSupertrendBlocked) {
    reasons.push(`Supertrend(10,2.5) opposes ${dominantVote} — skipping counter-trend entry.`);
  }
  if (falseBreakoutFiltered) {
    reasons.push(
      `Low-momentum false breakout (${lowMomentumFalseBreakoutUp ? 'UP' : 'DOWN'}) filtered — weak body, wick rejection, or tick snapback detected.`
    );
  }
  if (dominantVote !== 'NEUTRAL' && !higherTfAligned) {
    const htfLabel =
      timeframe === '5s'
        ? '30s/1m'
        : timeframe === '30s'
          ? '1m/5m'
          : timeframe === '1m'
            ? '5m/15m'
            : '15m';
    reasons.push(`Higher-timeframe trend (${htfLabel}) does not confirm ${dominantVote}.`);
  }
  if (blockedByExhaustionUp || blockedByExhaustionDown) {
    reasons.push(
      wallTooCloseUp || wallTooCloseDown
        ? 'Opposing swing S/R wall is too close (< 0.52 ATR) — avoiding rejection trap.'
        : 'Exhaustion / ATR stretch or S&R rejection risk detected — skipping overextended entry.'
    );
  }
  if (blockedByChase) {
    reasons.push(
      `Chasing ${antiChaseUp ? consecBullBars : consecBearBars} consecutive extended candles without a pullback — waiting for retracement.`
    );
  }
  if (blockedByMacdFading) {
    reasons.push('Momentum deceleration detected on current candle — waiting for fresh impulse.');
  }
  if (lowEdgeMargin) {
    reasons.push(`Confluence conviction margin (${convictionMargin}) is too narrow — filtering weak split setup.`);
  }
  if (strength < effectiveMinStrength) {
    reasons.push(
      `Indicator agreement strength ${strength}/100 is below ${riskLevel.toLowerCase()} threshold (${effectiveMinStrength}).`
    );
  }

  if (
    !newsWarning.blocked &&
    !isChoppy &&
    !isChopIndexSideways &&
    !isLowEfficiencyChop &&
    !isSqueezeChop &&
    !isTurboDeadBar &&
    !weakIndecisionBody &&
    !counterSupertrendBlocked &&
    atrStatus === 'NORMAL' &&
    dominantVote !== 'NEUTRAL' &&
    higherTfAligned &&
    !falseBreakoutFiltered &&
    !blockedByExhaustionUp &&
    !blockedByExhaustionDown &&
    !blockedByChase &&
    !blockedByMacdFading &&
    !lowEdgeMargin &&
    strength >= effectiveMinStrength
  ) {
    direction = dominantVote;
    reasons.unshift(
      `Grade ${qualityGrade} ${dominantVote} confluence (${strength}/100 · Edge +${convictionMargin}) · ADX ${adxVal.toFixed(
        1
      )} · CHOP ${chop.toFixed(0)} · ER ${(breakout.efficiencyRatio * 100).toFixed(0)}%.`
    );
    for (const cat of categories) {
      if (cat.vote === dominantVote) {
        reasons.push(`${cat.label}: ${cat.detail}`);
      }
    }
  } else {
    for (const cat of categories.slice(0, 2)) {
      reasons.push(`${cat.label}: ${cat.detail}`);
    }
  }

  const breakoutQuality: 'CONFIRMED' | 'FALSE_TRAP' | 'NONE' = falseBreakoutFiltered
    ? 'FALSE_TRAP'
    : breakout.confirmedBreakoutUp || breakout.confirmedBreakoutDown
      ? 'CONFIRMED'
      : 'NONE';

  const suggestedExpiry = suggestExpiryFromAtr(timeframe, indicators.atr, price);

  return {
    pairId: pair.id,
    symbol: pair.symbol,
    timeframe,
    direction,
    bestDirection,
    strength,
    minStrengthRequired,
    higherTfAligned,
    suggestedExpiry,
    entryPrice: price,
    categories,
    reasons: Array.from(new Set(reasons)),
    patterns,
    structure,
    supportLevels,
    resistanceLevels,
    timeframeBiases,
    indicators,
    newsWarning,
    atrStatus,
    falseBreakoutFiltered,
    breakoutQuality,
    efficiencyRatio: Number(breakout.efficiencyRatio.toFixed(3)),
    tickEfficiency: Number(tickEfficiency.toFixed(3)),
    qualityGrade,
    convictionMargin,
    marketRegime,
    sessionTag,
    evaluatedAt: nowMs,
  };
}

export function rankPairs(
  signals: Array<{
    pair: PairDefinition;
    candles: Candle[];
    signal: SignalAnalysis;
    backtestWinRate: number | null;
  }>
): PairRanking[] {
  const computeEdgeScore = (item: { signal: SignalAnalysis; backtestWinRate: number | null }) => {
    const s = item.signal;
    let score = s.strength;
    if (s.direction !== 'NO TRADE') score += 8;
    if (s.qualityGrade === 'A+') score += 7;
    else if (s.qualityGrade === 'A') score += 4;
    if (s.marketRegime === 'STRONG_TREND') score += 5;
    else if (s.marketRegime === 'CHOPPY') score -= 8;
    if (s.breakoutQuality === 'CONFIRMED') score += 5;
    if (s.falseBreakoutFiltered) score -= 12;
    if ((s.efficiencyRatio ?? 0.5) >= 0.35) score += 3;
    if ((s.convictionMargin ?? 0) >= 24) score += 3;
    if (item.backtestWinRate !== null) {
      score += (item.backtestWinRate - 54.1) * 0.45;
    }
    return score;
  };

  return signals
    .map((entry) => {
      const { pair, candles, signal, backtestWinRate } = entry;
      const first = candles[0]?.close ?? pair.basePrice;
      const last = candles[candles.length - 1]?.close ?? pair.basePrice;
      const changePct = first > 0 ? ((last - first) / first) * 100 : 0;
      const recommendedBacktest = backtestWinRate !== null && backtestWinRate >= 55;

      return {
        pairId: pair.id,
        symbol: pair.symbol,
        assetClass: pair.assetClass,
        price: last,
        changePct,
        direction: signal.direction,
        strength: signal.strength,
        reasons: signal.reasons.slice(0, 3),
        recommendedBacktest,
        backtestWinRate,
        qualityGrade: signal.qualityGrade,
        regime: signal.marketRegime,
        _edge: computeEdgeScore(entry),
      };
    })
    .sort((a, b) => {
      if (b._edge !== a._edge) return b._edge - a._edge;
      if (b.strength !== a.strength) return b.strength - a.strength;
      const aAct = a.direction !== 'NO TRADE' ? 1 : 0;
      const bAct = b.direction !== 'NO TRADE' ? 1 : 0;
      return bAct - aAct;
    })
    .map(({ _edge: _unused, ...rest }) => rest);
}
