import {
  BacktestEquityPoint,
  BacktestResult,
  BacktestTradeSample,
  Candle,
  IndicatorParams,
  PairDefinition,
  RiskPreset,
  Timeframe,
} from '../types/trading';
import { analyzeMarketSignal } from './analyzer';
import { DEFAULT_INDICATOR_PARAMS } from './constants';
import { aggregateCandles } from './indicators';

function getExpiryBars(timeframe: Timeframe): number {
  if (timeframe === '5s') return 1;
  if (timeframe === '30s') return 1;
  if (timeframe === '1m') return 2;
  if (timeframe === '5m') return 1;
  return 1;
}

export function runStrategyBacktest(options: {
  pair: PairDefinition;
  timeframe: Timeframe;
  candles: Candle[];
  riskLevel?: RiskPreset;
  params?: IndicatorParams;
  stepBars?: number;
}): BacktestResult {
  const {
    pair,
    timeframe,
    candles,
    riskLevel = 'MODERATE',
    params = DEFAULT_INDICATOR_PARAMS,
    stepBars = 1,
  } = options;

  const payoutRate = params.payoutRate || 0.85;
  const breakEvenWinRate = Number(((100 / (1 + payoutRate))).toFixed(1));
  const expiryBars = getExpiryBars(timeframe);

  if (candles.length < 110) {
    return {
      pairId: pair.id,
      symbol: pair.symbol,
      timeframe,
      candlesTested: candles.length,
      expiryBars,
      payoutRate,
      breakEvenWinRate,
      totalTrades: 0,
      wins: 0,
      losses: 0,
      ties: 0,
      winRate: 0,
      maxLosingStreak: 0,
      profitFactor: 0,
      netReturnUnits: 0,
      recommended: false,
      equityCurve: [],
      recentTrades: [],
      computedAt: Date.now(),
    };
  }

  const bars30s = timeframe === '5s' ? aggregateCandles(candles, 30) : candles;
  const bars1m = timeframe === '5s' || timeframe === '30s' ? aggregateCandles(candles, 60) : candles;
  const bars5m = timeframe === '5s' || timeframe === '30s' || timeframe === '1m' ? aggregateCandles(candles, 300) : candles;
  const bars15m =
    timeframe === '5s' || timeframe === '30s' || timeframe === '1m' || timeframe === '5m'
      ? aggregateCandles(candles, 900)
      : candles;

  let wins = 0;
  let losses = 0;
  let ties = 0;
  let equityUnits = 0;
  let losingStreak = 0;
  let maxLosingStreak = 0;
  let grossWinUnits = 0;
  let grossLossUnits = 0;

  const equityCurve: BacktestEquityPoint[] = [];
  const allTrades: BacktestTradeSample[] = [];
  const warmup = Math.min(220, Math.max(80, Math.floor(candles.length * 0.3)));

  for (let i = warmup; i < candles.length - expiryBars; i += Math.max(1, stepBars)) {
    const windowSlice = candles.slice(Math.max(0, i - 240), i + 1);
    const currentBar = windowSlice[windowSlice.length - 1];
    const cutoffTime = currentBar.time;

    const slice30s = bars30s.filter((b) => b.time <= cutoffTime).slice(-120);
    const slice1m = bars1m.filter((b) => b.time <= cutoffTime).slice(-120);
    const slice5m = bars5m.filter((b) => b.time <= cutoffTime).slice(-120);
    const slice15m = bars15m.filter((b) => b.time <= cutoffTime).slice(-120);

    const sig = analyzeMarketSignal({
      pair,
      timeframe,
      mtfCandles: {
        '5s': timeframe === '5s' ? windowSlice : undefined,
        '30s': timeframe === '30s' ? windowSlice : slice30s.length >= 30 ? slice30s : windowSlice,
        '1m': timeframe === '1m' ? windowSlice : slice1m.length >= 30 ? slice1m : windowSlice,
        '5m': slice5m.length >= 30 ? slice5m : slice1m.length >= 30 ? slice1m : windowSlice,
        '15m': slice15m.length >= 25 ? slice15m : slice5m.length >= 25 ? slice5m : windowSlice,
      },
      riskLevel,
      params,
      nowMs: cutoffTime * 1000,
      customEvents: [],
    });

    if (sig.direction === 'NO TRADE') continue;

    const entryPrice = currentBar.close;
    const exitPrice = candles[i + expiryBars].close;
    let outcome: 'WIN' | 'LOSS' | 'TIE' = 'TIE';
    let pnlUnits = 0;

    if (sig.direction === 'UP') {
      if (exitPrice > entryPrice) outcome = 'WIN';
      else if (exitPrice < entryPrice) outcome = 'LOSS';
    } else {
      if (exitPrice < entryPrice) outcome = 'WIN';
      else if (exitPrice > entryPrice) outcome = 'LOSS';
    }

    if (outcome === 'WIN') {
      wins++;
      losingStreak = 0;
      pnlUnits = payoutRate;
      grossWinUnits += payoutRate;
    } else if (outcome === 'LOSS') {
      losses++;
      losingStreak++;
      if (losingStreak > maxLosingStreak) maxLosingStreak = losingStreak;
      pnlUnits = -1;
      grossLossUnits += 1;
    } else {
      ties++;
    }

    equityUnits = Number((equityUnits + pnlUnits).toFixed(3));
    equityCurve.push({ time: currentBar.time, equityUnits });
    allTrades.push({
      entryTime: currentBar.time,
      direction: sig.direction,
      strength: sig.strength,
      entryPrice,
      exitPrice,
      outcome,
      pnlUnits: Number(pnlUnits.toFixed(3)),
    });
  }

  const totalTrades = wins + losses;
  const winRate = totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLossUnits > 0
      ? Number((grossWinUnits / grossLossUnits).toFixed(2))
      : grossWinUnits > 0
        ? Number(grossWinUnits.toFixed(2))
        : 0;

  return {
    pairId: pair.id,
    symbol: pair.symbol,
    timeframe,
    candlesTested: candles.length,
    expiryBars,
    payoutRate,
    breakEvenWinRate,
    totalTrades,
    wins,
    losses,
    ties,
    winRate,
    maxLosingStreak,
    profitFactor,
    netReturnUnits: Number(equityUnits.toFixed(2)),
    recommended: totalTrades >= 5 && winRate >= 55,
    equityCurve,
    recentTrades: allTrades.slice(-25).reverse(),
    computedAt: Date.now(),
  };
}
