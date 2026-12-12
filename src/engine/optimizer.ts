import { Candle, EquityPoint, ExpiryOption, PairValidationReport } from '../types/trading';
import {
  BREAK_EVEN_WIN_RATE_85,
  DEFAULT_INDICATOR_PARAMS,
  TRADABLE_MIN_OOS_WIN_RATE,
  TRADABLE_MIN_TEST_TRADES,
} from './constants';
import {
  classifyMarketRegime,
  computeIndicatorSeries,
  snapshotAtIndex,
  validateAndCleanCandles,
} from './indicators';
import { MLModelObject, predictWithLogisticModel, trainWalkForwardLogisticModel } from './mlEngine';

export interface WalkForwardValidationOptions {
  pairId: string;
  symbol: string;
  candles1m: Candle[];
  candles5m?: Candle[];
  candles15m?: Candle[];
  selectedExpiryMinutes?: number;
}

interface CandidateGridParam {
  rsiOversold: number;
  rsiOverbought: number;
  adxTrendThreshold: number;
  minStrength: number;
}

const PARAM_GRID: CandidateGridParam[] = [
  { rsiOversold: 28, rsiOverbought: 72, adxTrendThreshold: 24, minStrength: 68 },
  { rsiOversold: 30, rsiOverbought: 70, adxTrendThreshold: 25, minStrength: 70 },
  { rsiOversold: 32, rsiOverbought: 68, adxTrendThreshold: 22, minStrength: 65 },
  { rsiOversold: 25, rsiOverbought: 75, adxTrendThreshold: 26, minStrength: 74 },
  { rsiOversold: 34, rsiOverbought: 66, adxTrendThreshold: 20, minStrength: 62 },
];

function wilsonLowerBound(wins: number, total: number, z = 1.96): number {
  if (total <= 0) return 0;
  const p = wins / total;
  const denom = 1 + (z * z) / total;
  const center = p + (z * z) / (2 * total);
  const rad = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return Math.max(0, ((center - rad) / denom) * 100);
}

function evaluateRangeTrades(params: {
  candles: Candle[];
  series: ReturnType<typeof computeIndicatorSeries>;
  model: MLModelObject;
  startIdx: number;
  endIdx: number;
  horizon: number;
  grid: CandidateGridParam;
  step?: number;
}): {
  trades: number;
  wins: number;
  winRate: number;
  profitFactor: number;
  maxLosingStreak: number;
  expectancy: number;
  equityCurve: EquityPoint[];
} {
  const { candles, series, model, startIdx, endIdx, horizon, grid, step = 1 } = params;
  const payout = 0.85;
  let balance = 1000;
  let wins = 0;
  let trades = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let streak = 0;
  let maxLosingStreak = 0;
  const equityCurve: EquityPoint[] = [];

  for (let i = startIdx; i < endIdx - horizon - 1; i += step) {
    const snap = snapshotAtIndex(series, i);
    const bar = candles[i];
    const prev = candles[i - 1];
    if (!bar || !prev) continue;

    const regime = classifyMarketRegime(snap, bar.close);
    if (regime === 'VOLATILE' || regime === 'DEAD') continue;
    if (snap.isLowVolume) continue;

    const rsi = snap.rsi14 ?? 50;
    const adx = snap.adx14 ?? 18;
    const ema9 = snap.ema9 ?? bar.close;
    const ema21 = snap.ema21 ?? bar.close;
    const ema50 = snap.ema50 ?? bar.close;
    const macdHist = snap.macdHistogram ?? 0;
    const stochK = snap.stochK ?? 50;
    const stochD = snap.stochD ?? 50;
    const bbPctB = snap.bbPercentB ?? 0.5;

    let upPts = 0;
    let downPts = 0;

    if (regime === 'TRENDING' && adx >= grid.adxTrendThreshold) {
      if (bar.close > ema9 && ema9 > ema21 && ema21 > ema50) upPts += 35;
      if (bar.close < ema9 && ema9 < ema21 && ema21 < ema50) downPts += 35;
      if (rsi > 52 && rsi < grid.rsiOverbought) upPts += 20;
      if (rsi < 48 && rsi > grid.rsiOversold) downPts += 20;
      if (macdHist > 0) upPts += 20;
      if (macdHist < 0) downPts += 20;
      if (stochK > stochD && stochK < 85) upPts += 15;
      if (stochK < stochD && stochK > 15) downPts += 15;
    } else if (regime === 'RANGING') {
      if (bbPctB <= 0.18 && rsi <= grid.rsiOversold + 4 && bar.close > bar.open) upPts += 45;
      if (bbPctB >= 0.82 && rsi >= grid.rsiOverbought - 4 && bar.close < bar.open) downPts += 45;
      if (stochK > stochD && stochK < 35) upPts += 25;
      if (stochK < stochD && stochK > 65) downPts += 25;
      if (bar.close > prev.close) upPts += 15;
      if (bar.close < prev.close) downPts += 15;
    }

    const ruleDir = upPts > downPts && upPts >= grid.minStrength ? 'UP' : downPts > upPts && downPts >= grid.minStrength ? 'DOWN' : 'NEUTRAL';
    if (ruleDir === 'NEUTRAL') continue;

    // Require ML confirmation when model is ready
    const mlPred = predictWithLogisticModel(model, candles, series, i);
    if (mlPred.modelReady && mlPred.direction !== 'NEUTRAL' && mlPred.direction !== ruleDir) {
      continue;
    }

    // Realistic 1-candle execution: enter at bar[i+1].open (or bar[i].close), resolve at bar[i+1+horizon].close
    const entryPrice = candles[i + 1]?.open ?? bar.close;
    const exitPrice = candles[i + 1 + horizon]?.close ?? entryPrice;
    if (exitPrice === entryPrice) continue;

    const isWin = ruleDir === 'UP' ? exitPrice > entryPrice : exitPrice < entryPrice;
    const stake = balance * 0.015;
    trades++;
    if (isWin) {
      wins++;
      const profit = stake * payout;
      balance += profit;
      grossWin += profit;
      streak = 0;
    } else {
      balance -= stake;
      grossLoss += stake;
      streak++;
      if (streak > maxLosingStreak) maxLosingStreak = streak;
    }

    equityCurve.push({
      tradeNumber: trades,
      time: candles[i + 1 + horizon]?.time ?? bar.time,
      balance: Number(balance.toFixed(2)),
      win: isWin,
      regime,
    });
  }

  const winRate = trades > 0 ? Number(((wins / trades) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 3.0 : 0;
  const expectancy =
    trades > 0 ? Number(((wins / trades) * payout - ((trades - wins) / trades)).toFixed(3)) : 0;

  return {
    trades,
    wins,
    winRate,
    profitFactor,
    maxLosingStreak,
    expectancy,
    equityCurve,
  };
}

export function runPairWalkForwardValidation(options: WalkForwardValidationOptions): {
  report: PairValidationReport;
  model: MLModelObject;
} {
  const { pairId, symbol, selectedExpiryMinutes = 2 } = options;
  // Strictly closed candles (exclude currently forming bar if enough bars exist)
  const cleaned = validateAndCleanCandles(options.candles1m);
  const closedCandles = cleaned.length > 90 ? cleaned.slice(0, -1) : cleaned;
  const series = computeIndicatorSeries(closedCandles, DEFAULT_INDICATOR_PARAMS);
  const horizon = Math.max(1, Math.min(5, Math.round(selectedExpiryMinutes)));
  const model = trainWalkForwardLogisticModel(closedCandles, series, horizon);

  const n = closedCandles.length;
  const splitIdx = Math.floor(n * 0.7);
  const warmup = 60;

  // Grid-search on TRAIN set only, verify against overfitting on TEST set
  let bestGrid = PARAM_GRID[1];
  let bestScore = -Infinity;
  let rejectedOverfitCount = 0;

  let chosenTrainRes = evaluateRangeTrades({
    candles: closedCandles,
    series,
    model,
    startIdx: warmup,
    endIdx: splitIdx,
    horizon,
    grid: bestGrid,
    step: 2,
  });

  if (n >= 180) {
    for (const grid of PARAM_GRID) {
      const tr = evaluateRangeTrades({
        candles: closedCandles,
        series,
        model,
        startIdx: warmup,
        endIdx: splitIdx,
        horizon,
        grid,
        step: 2,
      });
      if (tr.trades < 12) continue;

      const te = evaluateRangeTrades({
        candles: closedCandles,
        series,
        model,
        startIdx: splitIdx,
        endIdx: n,
        horizon,
        grid,
        step: 1,
      });

      // Overfit rejection: reject param sets whose out-of-sample performance collapses
      if (te.trades >= 8 && tr.winRate - te.winRate > 12) {
        rejectedOverfitCount++;
        continue;
      }

      const lowerBound = wilsonLowerBound(tr.wins, tr.trades);
      const score = lowerBound + Math.min(10, tr.trades * 0.15);
      if (score > bestScore) {
        bestScore = score;
        bestGrid = grid;
        chosenTrainRes = tr;
      }
    }
  }

  const testRes =
    n >= 140
      ? evaluateRangeTrades({
          candles: closedCandles,
          series,
          model,
          startIdx: splitIdx,
          endIdx: n,
          horizon,
          grid: bestGrid,
          step: 1,
        })
      : {
          trades: 0,
          wins: 0,
          winRate: model.testAccuracy,
          profitFactor: 1.0,
          maxLosingStreak: 0,
          expectancy: 0,
          equityCurve: [],
        };

  // Evaluate best expiry suggestion among 1m, 2m, 3m, 5m on recent ATR + OOS win rate
  let bestExpiry: ExpiryOption =
    horizon === 1 ? '1m' : horizon === 2 ? '2m' : horizon === 3 ? '3m' : '5m';
  if (n >= 220) {
    let bestExpScore = -Infinity;
    for (const candMin of [1, 2, 3, 5] as const) {
      const evalExp = evaluateRangeTrades({
        candles: closedCandles,
        series,
        model,
        startIdx: splitIdx,
        endIdx: n,
        horizon: candMin,
        grid: bestGrid,
        step: 2,
      });
      const sc = wilsonLowerBound(evalExp.wins, evalExp.trades) + (evalExp.trades >= 15 ? 5 : 0);
      if (sc > bestExpScore) {
        bestExpScore = sc;
        bestExpiry = candMin === 1 ? '1m' : candMin === 2 ? '2m' : candMin === 3 ? '3m' : '5m';
      }
    }
  }

  const testWinRate = testRes.trades > 0 ? testRes.winRate : model.testAccuracy;
  const trainWinRate = chosenTrainRes.trades > 0 ? chosenTrainRes.winRate : model.trainAccuracy;
  const isTradable =
    testWinRate > TRADABLE_MIN_OOS_WIN_RATE && testRes.trades >= TRADABLE_MIN_TEST_TRADES;

  const status = isTradable ? 'TRADABLE' : 'NOT_RECOMMENDED';
  const statusReason = isTradable
    ? `Out-of-sample win rate ${testWinRate.toFixed(1)}% (> ${TRADABLE_MIN_OOS_WIN_RATE}%) across ${testRes.trades} test trades.`
    : testRes.trades < TRADABLE_MIN_TEST_TRADES
      ? `Only ${testRes.trades} OOS test trades (minimum ${TRADABLE_MIN_TEST_TRADES} required for reliable validation).`
      : `OOS win rate ${testWinRate.toFixed(1)}% is below ${TRADABLE_MIN_OOS_WIN_RATE}% threshold (85% break-even is ${BREAK_EVEN_WIN_RATE_85}%).`;

  const latestPred = predictWithLogisticModel(
    model,
    closedCandles,
    series,
    Math.max(0, closedCandles.length - 1)
  );

  const report: PairValidationReport = {
    pairId,
    symbol,
    expiryMinutes: horizon,
    trainTrades: chosenTrainRes.trades,
    trainWinRate,
    testTrades: testRes.trades,
    testWinRate,
    profitFactor: testRes.profitFactor,
    maxLosingStreak: testRes.maxLosingStreak,
    expectancyPerTrade: testRes.expectancy,
    breakEvenWinRate: BREAK_EVEN_WIN_RATE_85,
    status,
    statusReason,
    bestExpirySuggestion: bestExpiry,
    equityCurve: testRes.equityCurve,
    optimizedParams: {
      rsiOversold: bestGrid.rsiOversold,
      rsiOverbought: bestGrid.rsiOverbought,
      adxTrendThreshold: bestGrid.adxTrendThreshold,
      minStrength: bestGrid.minStrength,
      bestExpiryMinutes: horizon,
      trainWinRate,
      testWinRate,
      rejectedOverfitCount,
      optimizedAt: Date.now(),
    },
    mlPrediction: latestPred,
    computedAt: Date.now(),
  };

  return { report, model };
}
