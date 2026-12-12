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
  computeIndicatorSeries,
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
  if (candles.length < 30) {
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
  const rsiVal = ind.rsi ?? 50;
  const adxVal = ind.adx ?? 15;
  const macdHist = ind.macdHistogram ?? 0;

  let upPoints = 0;
  let downPoints = 0;

  if (lastClose > ema9 && ema9 > ema21) upPoints += 2;
  if (lastClose < ema9 && ema9 < ema21) downPoints += 2;

  if (ema21 > ema50) upPoints += 1;
  if (ema21 < ema50) downPoints += 1;

  if (rsiVal >= 51 && rsiVal <= Math.max(params.rsiOverbought, 78)) upPoints += 1;
  if (rsiVal <= 49 && rsiVal >= Math.min(params.rsiOversold, 22)) downPoints += 1;

  if (macdHist > 0) upPoints += 1;
  if (macdHist < 0) downPoints += 1;

  if (structure === 'BULLISH_HH_HL') upPoints += 1;
  if (structure === 'BEARISH_LH_LL') downPoints += 1;

  let direction: CategoryVote = 'NEUTRAL';
  if (upPoints >= 3 && upPoints > downPoints) direction = 'UP';
  if (downPoints >= 3 && downPoints > upPoints) direction = 'DOWN';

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
    return atrPct < 0.01 ? '30s' : '5s';
  }
  if (timeframe === '30s') {
    return atrPct < 0.02 ? '1m' : '30s';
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
      },
      newsWarning,
      atrStatus: 'LOW',
      evaluatedAt: nowMs,
    };
  }

  const series = computeIndicatorSeries(candles, params);
  const indicators = extractLatestIndicators(candles, params);
  const { patterns, bullishScore, bearishScore } = detectCandlestickPatterns(candles);
  const { structure, supportLevels, resistanceLevels } = detectStructureAndLevels(candles);

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const price = last.close;

  const ema9 = indicators.ema9 ?? price;
  const ema21 = indicators.ema21 ?? price;
  const ema50 = indicators.ema50 ?? price;
  const ema200 = indicators.ema200 ?? ema50;
  const ema9Prev3 =
    series.ema9Series.length >= 4 ? series.ema9Series[series.ema9Series.length - 4] : ema9;
  const ema21Prev3 =
    series.ema21Series.length >= 4 ? series.ema21Series[series.ema21Series.length - 4] : ema21;
  const ema9Slope = ema9 - ema9Prev3;
  const ema21Slope = ema21 - ema21Prev3;

  const rsiVal = indicators.rsi ?? 50;
  const macdLine = indicators.macdLine ?? 0;
  const macdSignal = indicators.macdSignal ?? 0;
  const macdHist = indicators.macdHistogram ?? 0;
  const prevMacdHist =
    series.macdSeries.length >= 2 ? series.macdSeries[series.macdSeries.length - 2].histogram ?? macdHist : macdHist;
  const bbUpper = indicators.bbUpper ?? price * 1.002;
  const bbMiddle = indicators.bbMiddle ?? price;
  const bbLower = indicators.bbLower ?? price * 0.998;
  const bbPercentB = indicators.bbPercentB ?? 0.5;
  const stochK = indicators.stochK ?? 50;
  const stochD = indicators.stochD ?? 50;
  const atrVal = indicators.atr ?? price * pair.volatility;
  const atrBaseline = indicators.atrBaseline ?? atrVal;
  const adxVal = indicators.adx ?? 15;
  const pdi = indicators.pdi ?? 20;
  const mdi = indicators.mdi ?? 20;

  // ATR health check: filter ultra-dead market (<0.4x avg ATR) or abnormal shock spike (>2.5x avg ATR)
  let atrStatus: 'NORMAL' | 'LOW' | 'SPIKE' = 'NORMAL';
  if (atrBaseline > 0) {
    if (atrVal < atrBaseline * 0.4) atrStatus = 'LOW';
    else if (atrVal > atrBaseline * 2.5) atrStatus = 'SPIKE';
  }

  // 1. TREND (30%): EMA 9/21/50/200 stack + HH/HL or LH/LL + DI+/DI-
  const minEmaSpread = atrVal * 0.03;
  const emaBull = price > ema9 && ema9 - ema21 > minEmaSpread;
  const emaBear = price < ema9 && ema21 - ema9 > minEmaSpread;

  let trendUp = 0;
  let trendDown = 0;
  if (emaBull) trendUp += 12;
  if (emaBear) trendDown += 12;
  if (ema21 - ema50 > minEmaSpread) trendUp += 6;
  if (ema50 - ema21 > minEmaSpread) trendDown += 6;
  if (price > ema200) trendUp += 4;
  if (price < ema200) trendDown += 4;
  if (structure === 'BULLISH_HH_HL') trendUp += 5;
  if (structure === 'BEARISH_LH_LL') trendDown += 5;
  if (pdi > mdi + 2) trendUp += 3;
  if (mdi > pdi + 2) trendDown += 3;

  const trendVote: CategoryVote = trendUp >= 15 && trendUp > trendDown ? 'UP' : trendDown >= 15 && trendDown > trendUp ? 'DOWN' : 'NEUTRAL';
  const trendScore = Math.min(30, trendVote === 'UP' ? trendUp : trendVote === 'DOWN' ? trendDown : Math.max(trendUp, trendDown) * 0.5);
  const trendDetail =
    trendVote === 'UP'
      ? `EMA stack & ${structure === 'BULLISH_HH_HL' ? 'HH/HL structure' : '+DI bias'} bullish`
      : trendVote === 'DOWN'
        ? `EMA stack & ${structure === 'BEARISH_LH_LL' ? 'LH/LL structure' : '-DI bias'} bearish`
        : 'Mixed EMA ribbon & flat trend structure';

  // 2. MOMENTUM (25%): RSI(14) + MACD(12,26,9) + Stochastic(14,3,3)
  const strongTrendAdx = adxVal >= params.adxMinTrend;
  let momUp = 0;
  let momDown = 0;
  if ((rsiVal >= 52 && rsiVal < params.rsiOverbought) || (rsiVal <= params.rsiOversold && last.close > last.open)) {
    momUp += 9;
  } else if (strongTrendAdx && trendUp >= 15 && rsiVal >= params.rsiOverbought && rsiVal <= 85) {
    momUp += 6;
  }
  if ((rsiVal <= 48 && rsiVal > params.rsiOversold) || (rsiVal >= params.rsiOverbought && last.close < last.open)) {
    momDown += 9;
  } else if (strongTrendAdx && trendDown >= 15 && rsiVal <= params.rsiOversold && rsiVal >= 15) {
    momDown += 6;
  }

  const macdScale = Math.max(Math.abs(price) * 0.00001, atrVal * 0.004);
  if (macdLine > macdSignal && macdHist > macdScale) {
    momUp += macdHist >= prevMacdHist * 0.85 ? 9 : 6;
  }
  if (macdLine < macdSignal && macdHist < -macdScale) {
    momDown += macdHist <= prevMacdHist * 0.85 ? 9 : 6;
  }

  if (stochK > stochD && stochK < 86) momUp += 7;
  else if (strongTrendAdx && trendUp >= 15 && stochK >= stochD && stochK <= 96) momUp += 5;
  if (stochK < stochD && stochK > 14) momDown += 7;
  else if (strongTrendAdx && trendDown >= 15 && stochK <= stochD && stochK >= 4) momDown += 5;

  const momVote: CategoryVote = momUp >= 13 && momUp > momDown ? 'UP' : momDown >= 13 && momDown > momUp ? 'DOWN' : 'NEUTRAL';
  const momScore = Math.min(25, momVote === 'UP' ? momUp : momVote === 'DOWN' ? momDown : Math.max(momUp, momDown) * 0.6);
  const momDetail = `RSI ${rsiVal.toFixed(1)}, MACD Hist ${macdHist >= 0 ? '+' : ''}${macdHist.toFixed(5)}, Stoch ${stochK.toFixed(0)}/${stochD.toFixed(0)}`;

  // 3. PRICE ACTION / PATTERNS (20%): Candlestick patterns + Close Location Value (CLV) + wick exhaustion filter
  const bodySize = Math.abs(last.close - last.open);
  const candleRange = Math.max(1e-9, last.high - last.low);
  const clv = (last.close - last.low) / candleRange; // 1.0 = closed at high, 0.0 = closed at low
  const upperWick = last.high - Math.max(last.open, last.close);
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const bullishRejection = lowerWick > Math.max(bodySize * 1.25, atrVal * 0.22) && bbPercentB <= 0.38;
  const bearishRejection = upperWick > Math.max(bodySize * 1.25, atrVal * 0.22) && bbPercentB >= 0.62;
  const upperExhaustion = upperWick > Math.max(bodySize * 1.15, candleRange * 0.42) && bbPercentB >= 0.72;
  const lowerExhaustion = lowerWick > Math.max(bodySize * 1.15, candleRange * 0.42) && bbPercentB <= 0.28;

  let paUp = 0;
  let paDown = 0;
  if (last.close > last.open && clv >= 0.58 && !upperExhaustion) paUp += 8;
  else if (last.close > last.open) paUp += 3;
  if (last.close < last.open && clv <= 0.42 && !lowerExhaustion) paDown += 8;
  else if (last.close < last.open) paDown += 3;
  if (last.close > ema9 && ema9 > ema21 && ema9Slope > 0) paUp += 4;
  if (last.close < ema9 && ema9 < ema21 && ema9Slope < 0) paDown += 4;
  if (bullishScore > 0) paUp += Math.min(12, Math.round(bullishScore * 6));
  if (bearishScore > 0) paDown += Math.min(12, Math.round(bearishScore * 6));
  if (bullishRejection && rsiVal <= 40) paUp += 5;
  if (bearishRejection && rsiVal >= 60) paDown += 5;
  if (last.close > prev.high && clv >= 0.62) paUp += 4;
  if (last.close < prev.low && clv <= 0.38) paDown += 4;

  const paVote: CategoryVote = paUp >= 10 && paUp > paDown ? 'UP' : paDown >= 10 && paDown > paUp ? 'DOWN' : 'NEUTRAL';
  const paScore = Math.min(20, paVote === 'UP' ? paUp : paVote === 'DOWN' ? paDown : Math.max(paUp, paDown) * 0.6);
  const paDetail =
    patterns.length > 0
      ? `Patterns: ${patterns.join(', ')}`
      : paVote !== 'NEUTRAL'
        ? `Strong ${paVote === 'UP' ? 'bullish' : 'bearish'} price action`
        : 'Consolidating candle body';

  // 4. VOLATILITY (15%): Bollinger Bands position/rejection + ADX & healthy ATR
  let volUp = 0;
  let volDown = 0;
  const maxBandUp = strongTrendAdx ? 0.93 : 0.88;
  const minBandDown = strongTrendAdx ? 0.07 : 0.12;
  if (((price > bbMiddle && bbPercentB > 0.52 && bbPercentB < maxBandUp) || (prev.low <= bbLower && last.close > bbLower)) && !upperExhaustion) {
    volUp += 7;
  }
  if (((price < bbMiddle && bbPercentB < 0.48 && bbPercentB > minBandDown) || (prev.high >= bbUpper && last.close < bbUpper)) && !lowerExhaustion) {
    volDown += 7;
  }
  const volBaseBonus = atrStatus === 'NORMAL' ? (strongTrendAdx ? 8 : adxVal >= 17 ? 5 : 2) : 0;
  volUp += volUp > 0 ? volBaseBonus : 0;
  volDown += volDown > 0 ? volBaseBonus : 0;

  const volVote: CategoryVote = volUp >= 9 && volUp > volDown ? 'UP' : volDown >= 9 && volDown > volUp ? 'DOWN' : 'NEUTRAL';
  const volScore = Math.min(15, volVote === 'UP' ? volUp : volVote === 'DOWN' ? volDown : volBaseBonus);
  const volDetail = `BB ${(bbPercentB * 100).toFixed(0)}%B · ADX ${adxVal.toFixed(1)} · ATR ${atrStatus}`;

  // 5. SUPPORT / RESISTANCE (10%): Proximity / bounce off swing zones without running directly into opposing level
  const nearestSupport = supportLevels.length ? supportLevels[supportLevels.length - 1] : null;
  const nearestResistance = resistanceLevels.length ? resistanceLevels[0] : null;
  const nearSupport = nearestSupport !== null && Math.abs(price - nearestSupport) <= atrVal * 1.6;
  const nearResistance = nearestResistance !== null && Math.abs(price - nearestResistance) <= atrVal * 1.6;
  const roomToRes = nearestResistance === null || nearestResistance - price > atrVal * 0.8;
  const roomToSup = nearestSupport === null || price - nearestSupport > atrVal * 0.8;

  let srUp = 0;
  let srDown = 0;
  if (nearSupport && last.close > last.open) srUp += 6;
  if (roomToRes) srUp += 4;
  if (nearResistance && last.close < last.open) srDown += 6;
  if (roomToSup) srDown += 4;

  const srVote: CategoryVote = srUp > srDown && srUp >= 6 ? 'UP' : srDown > srUp && srDown >= 6 ? 'DOWN' : 'NEUTRAL';
  const srScore = Math.min(10, srVote === 'UP' ? srUp : srVote === 'DOWN' ? srDown : 5);
  const srDetail = nearSupport
    ? 'Rebounding above swing support'
    : nearResistance
      ? 'Rejecting near swing resistance'
      : 'Clear room between S/R zones';

  const categories: WeightedCategoryScore[] = [
    { id: 'trend', label: 'Trend (EMA + Structure)', weight: 30, score: Math.round(trendScore), vote: trendVote, detail: trendDetail },
    { id: 'momentum', label: 'Momentum (RSI + MACD + Stoch)', weight: 25, score: Math.round(momScore), vote: momVote, detail: momDetail },
    { id: 'priceAction', label: 'Price Action / Patterns', weight: 20, score: Math.round(paScore), vote: paVote, detail: paDetail },
    { id: 'volatility', label: 'Volatility (BB + ATR + ADX)', weight: 15, score: Math.round(volScore), vote: volVote, detail: volDetail },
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
    if (timeframe === '5s' && bias30s) {
      higherTfAligned =
        (bias30s.direction === dominantVote && bias1m.direction !== opposite) ||
        (bias30s.direction !== opposite && bias1m.direction === dominantVote) ||
        (bias30s.direction !== opposite && bias1m.direction !== opposite && strongTrendAdx && trendVote === dominantVote);
    } else if (timeframe === '30s') {
      higherTfAligned =
        (bias1m.direction === dominantVote && bias5m.direction !== opposite) ||
        (bias1m.direction !== opposite && bias5m.direction === dominantVote) ||
        (bias1m.direction !== opposite && bias5m.direction !== opposite && strongTrendAdx && trendVote === dominantVote);
    } else if (timeframe === '1m') {
      higherTfAligned =
        (bias5m.direction === dominantVote && bias15m.direction !== opposite) ||
        (bias5m.direction === 'NEUTRAL' && bias15m.direction === dominantVote) ||
        (bias5m.direction !== opposite && bias15m.direction !== opposite && strongTrendAdx && trendVote === dominantVote);
    } else if (timeframe === '5m') {
      higherTfAligned =
        bias15m.direction === dominantVote ||
        (bias15m.direction === 'NEUTRAL' && strongTrendAdx && trendVote === dominantVote);
    } else {
      higherTfAligned =
        (dominantVote === 'UP' && price > ema200 && pdi >= mdi) ||
        (dominantVote === 'DOWN' && price < ema200 && mdi >= pdi);
    }
  }

  const rawStrength = dominantVote === 'UP' ? totalUpScore : dominantVote === 'DOWN' ? totalDownScore : Math.max(totalUpScore, totalDownScore);
  const strength = Math.max(0, Math.min(100, rawStrength));

  // Real-time sub-second tick impulse for turbo 5s & 30s entries
  let tickUpScore = 0;
  let tickDownScore = 0;
  const freshTicks = recentTicks.filter((tk) => nowMs - tk.timeMs <= 12000);
  if (freshTicks.length >= 3) {
    const firstTick = freshTicks[0].price;
    const latestTick = freshTicks[freshTicks.length - 1].price;
    const tickDelta = latestTick - firstTick;
    let upSteps = 0;
    let downSteps = 0;
    for (let i = 1; i < freshTicks.length; i++) {
      if (freshTicks[i].price > freshTicks[i - 1].price) upSteps++;
      else if (freshTicks[i].price < freshTicks[i - 1].price) downSteps++;
    }
    const tickBiasWeight = timeframe === '5s' ? 14 : timeframe === '30s' ? 9 : 4;
    if (tickDelta > 0 && upSteps >= downSteps) tickUpScore += tickBiasWeight;
    else if (tickDelta < 0 && downSteps >= upSteps) tickDownScore += tickBiasWeight;
  }

  // Overextension veto: never take blind continuation UP right into BB upper exhaustion / resistance wall (and inverse)
  const blockedByExhaustionUp =
    dominantVote === 'UP' && ((bbPercentB >= 0.96 && upperExhaustion) || (!roomToRes && rsiVal >= 74 && bearishRejection));
  const blockedByExhaustionDown =
    dominantVote === 'DOWN' && ((bbPercentB <= 0.04 && lowerExhaustion) || (!roomToSup && rsiVal <= 26 && bullishRejection));
  const blockedByMacdFading =
    (dominantVote === 'UP' && macdHist < prevMacdHist * 0.65 && last.close < last.open) ||
    (dominantVote === 'DOWN' && macdHist > prevMacdHist * 0.65 && last.close > last.open);

  // MTF + EMA slope + 3-bar ATR velocity + MACD expansion + rejection + live tick conviction for accurate directional bias
  const bar3Ago = candles.length >= 4 ? candles[candles.length - 4].close : price;
  const roc3Atr = atrVal > 0 ? (price - bar3Ago) / atrVal : 0;
  let upConviction = totalUpScore + tickUpScore;
  let downConviction = totalDownScore + tickDownScore;

  if (ema9Slope > atrVal * 0.02) upConviction += 7;
  else if (ema9Slope < -atrVal * 0.02) downConviction += 7;

  if (ema21Slope > 0) upConviction += 5;
  else if (ema21Slope < 0) downConviction += 5;

  if (macdHist > prevMacdHist && macdHist > 0) upConviction += 5;
  else if (macdHist < prevMacdHist && macdHist < 0) downConviction += 5;

  if (roc3Atr > 0.35 && !upperExhaustion) upConviction += 6;
  else if (roc3Atr < -0.35 && !lowerExhaustion) downConviction += 6;

  if (clv >= 0.66 && last.close > last.open) upConviction += 4;
  else if (clv <= 0.34 && last.close < last.open) downConviction += 4;

  if (bullishRejection && rsiVal <= 40) upConviction += 8;
  if (bearishRejection && rsiVal >= 60) downConviction += 8;

  if (upperExhaustion || (!roomToRes && rsiVal >= 74)) upConviction -= 10;
  if (lowerExhaustion || (!roomToSup && rsiVal <= 26)) downConviction -= 10;

  for (const tfBias of timeframeBiases) {
    if (tfBias.timeframe === timeframe) continue;
    const w = tfBias.timeframe === '1m' || tfBias.timeframe === '5m' ? 8 : 6;
    if (tfBias.direction === 'UP') upConviction += w;
    else if (tfBias.direction === 'DOWN') downConviction += w;
  }

  const tieBreakScore =
    (ema9 >= ema21 ? 1 : -1) +
    (price >= ema21 ? 1 : -1) +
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

  const reasons: string[] = [];
  let direction: SignalDirection = 'NO TRADE';
  const isChoppy = adxVal < params.adxMinTrend;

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
  if (atrStatus === 'LOW') {
    reasons.push('ATR volatility is too low (flat market) — waiting for expansion.');
  } else if (atrStatus === 'SPIKE') {
    reasons.push('ATR volatility spike detected (> 2.5x baseline) — erratic price action.');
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
    reasons.push('Exhaustion / S&R rejection risk detected — skipping overextended entry.');
  }
  if (blockedByMacdFading) {
    reasons.push('Momentum deceleration detected on current candle — waiting for fresh impulse.');
  }
  if (strength < minStrengthRequired) {
    reasons.push(
      `Indicator agreement strength ${strength}/100 is below ${riskLevel.toLowerCase()} threshold (${minStrengthRequired}).`
    );
  }

  if (
    !newsWarning.blocked &&
    !isChoppy &&
    atrStatus === 'NORMAL' &&
    dominantVote !== 'NEUTRAL' &&
    higherTfAligned &&
    !blockedByExhaustionUp &&
    !blockedByExhaustionDown &&
    !blockedByMacdFading &&
    strength >= minStrengthRequired
  ) {
    direction = dominantVote;
    reasons.unshift(
      `Multi-timeframe ${dominantVote} agreement (${strength}/100) with ADX ${adxVal.toFixed(1)} & normal ATR.`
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
  return signals
    .map(({ pair, candles, signal, backtestWinRate }) => {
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
      };
    })
    .sort((a, b) => {
      // Sort primarily by Strength descending; prioritize actionable UP/DOWN signals on ties
      if (b.strength !== a.strength) return b.strength - a.strength;
      const aAct = a.direction !== 'NO TRADE' ? 1 : 0;
      const bAct = b.direction !== 'NO TRADE' ? 1 : 0;
      return bAct - aAct;
    });
}
