import {
  Candle,
  DetectedPattern,
  MarketStructureSnapshot,
  PairValidationReport,
  RiskPreset,
  SignalDirection,
  SignalResult,
  TrendBias,
} from '../types/trading';
import { analyzeMarketSignal } from '../engine/analyzer';
import {
  DEFAULT_INDICATOR_PARAMS,
  RISK_PRESET_THRESHOLDS,
  STRICT_MIN_OOS_WIN_RATE,
  getPairDefinition,
} from '../engine/constants';
import { computeIndicatorSeries, validateAndCleanCandles } from '../engine/indicators';
import { MLModelObject, predictWithLogisticModel } from '../engine/mlEngine';
import { runPairWalkForwardValidation } from '../engine/optimizer';

interface CachedModelEntry {
  model: MLModelObject;
  report: PairValidationReport;
  trainedAt: number;
}

function mapBias(dir: 'UP' | 'DOWN' | 'NEUTRAL'): TrendBias {
  if (dir === 'UP') return 'UPTREND';
  if (dir === 'DOWN') return 'DOWNTREND';
  return 'NEUTRAL';
}

export class AnalysisWorkerClient {
  private cache = new Map<string, CachedModelEntry>();

  public runValidationAndAnalyze(
    params: {
      pairId: string;
      symbol: string;
      candles1m: Candle[];
      candles5m: Candle[];
      candles15m: Candle[];
      expiryMinutes: number;
      riskPreset: RiskPreset;
      liveWinRate30: number | null;
      pairPaused: boolean;
      forceRetrain?: boolean;
    },
    mode: 'VALIDATE_AND_ANALYZE' | 'ANALYZE_ONLY' = 'VALIDATE_AND_ANALYZE'
  ): Promise<{ report: PairValidationReport | null; signal: SignalResult | null }> {
    const cleaned1m = validateAndCleanCandles(params.candles1m);
    const cleaned5m = validateAndCleanCandles(params.candles5m);
    const cleaned15m = validateAndCleanCandles(params.candles15m);

    // Use strictly CLOSED candles for analysis (drop currently forming candle when sufficient bars exist)
    const closed1m = cleaned1m.length > 70 ? cleaned1m.slice(0, -1) : cleaned1m;
    const closed5m = cleaned5m.length > 40 ? cleaned5m.slice(0, -1) : cleaned5m;
    const closed15m = cleaned15m.length > 30 ? cleaned15m.slice(0, -1) : cleaned15m;

    if (closed1m.length < 60) {
      return Promise.resolve({ report: null, signal: null });
    }

    const cacheKey = `${params.pairId}:${params.expiryMinutes}`;
    const existing = this.cache.get(cacheKey);
    const shouldTrain =
      params.forceRetrain ||
      mode === 'VALIDATE_AND_ANALYZE' ||
      !existing ||
      Date.now() - existing.trainedAt > 55 * 60 * 1000;

    let report: PairValidationReport;
    let model: MLModelObject;

    if (shouldTrain) {
      const val = runPairWalkForwardValidation({
        pairId: params.pairId,
        symbol: params.symbol,
        candles1m: closed1m,
        candles5m: closed5m,
        candles15m: closed15m,
        selectedExpiryMinutes: params.expiryMinutes,
      });
      report = val.report;
      model = val.model;
      this.cache.set(cacheKey, { model, report, trainedAt: Date.now() });
    } else {
      report = existing.report;
      model = existing.model;
    }

    const pairDef = getPairDefinition(params.pairId);
    const optParams = {
      ...DEFAULT_INDICATOR_PARAMS,
      rsiOversold: report.optimizedParams.rsiOversold,
      rsiOverbought: report.optimizedParams.rsiOverbought,
      adxTrendThreshold: report.optimizedParams.adxTrendThreshold,
    };

    const sig = analyzeMarketSignal({
      pair: pairDef,
      timeframe: '1m',
      mtfCandles: {
        '1m': closed1m,
        '5m': closed5m.length >= 30 ? closed5m : closed1m,
        '15m': closed15m.length >= 20 ? closed15m : closed1m,
      },
      riskLevel: params.riskPreset,
      params: optParams,
    });

    const series1m = computeIndicatorSeries(closed1m, optParams);
    const mlPrediction = predictWithLogisticModel(model, closed1m, series1m, closed1m.length - 1);

    // Combine rule confluence + ML probability + regime fit + OOS edge
    const ruleScore = sig.strength;
    const mlMarginProb = Math.max(mlPrediction.probUp, mlPrediction.probDown);
    const mlAlignmentScore = mlPrediction.modelReady
      ? Math.round(Math.min(100, Math.max(25, (mlMarginProb - 0.45) * 200)))
      : 50;

    const regimeFitScore =
      sig.regime === 'VOLATILE' || sig.regime === 'DEAD'
        ? 15
        : sig.regime === 'TRENDING' && (sig.indicators.adx14 ?? 0) >= 25
          ? 88
          : sig.regime === 'RANGING'
            ? 74
            : 60;

    const oosEdgeScore = Math.round(
      Math.max(15, Math.min(100, (report.testWinRate - 45) * 3.5))
    );

    const combinedStrength = Math.round(
      Math.max(
        0,
        Math.min(
          100,
          0.45 * ruleScore + 0.25 * mlAlignmentScore + 0.15 * regimeFitScore + 0.15 * oosEdgeScore
        )
      )
    );

    const minThreshold = Math.max(
      RISK_PRESET_THRESHOLDS[params.riskPreset],
      report.optimizedParams.minStrength
    );

    const noTradeReasons: string[] = [];
    if (params.pairPaused) {
      noTradeReasons.push('Pair auto-paused: live win rate fell below 52% over the last 30 signals.');
    }
    if (sig.newsWarning.blocked) {
      noTradeReasons.push(
        `High-impact ${sig.newsWarning.currency} news window (${sig.newsWarning.eventTitle}) active.`
      );
    }
    if (sig.regime === 'VOLATILE' || sig.regime === 'DEAD') {
      noTradeReasons.push(`Market regime is ${sig.regime} — strictly NO TRADE.`);
    }
    if (sig.indicators.isLowVolume) {
      noTradeReasons.push('Volume below 40% of 20-bar average — low liquidity filter.');
    }
    if (!sig.higherTfAligned) {
      noTradeReasons.push('1m/5m/15m higher-timeframe trend alignment missing.');
    }
    if (sig.direction === 'NO TRADE') {
      for (const r of sig.reasons) {
        if (!noTradeReasons.includes(r)) noTradeReasons.push(r);
      }
    }

    const ruleDir = sig.direction;
    const mlDir = mlPrediction.direction;
    const mlConflict =
      mlPrediction.modelReady &&
      ruleDir !== 'NO TRADE' &&
      mlDir !== 'NEUTRAL' &&
      mlDir !== ruleDir;

    if (mlConflict) {
      noTradeReasons.push(
        `ML model (${mlDir} ${(mlMarginProb * 100).toFixed(1)}%) conflicts with rule bias (${ruleDir}).`
      );
    }

    if (report.testTrades >= 30 && report.testWinRate < STRICT_MIN_OOS_WIN_RATE) {
      noTradeReasons.push(
        `Out-of-sample win rate ${report.testWinRate.toFixed(1)}% is below ${STRICT_MIN_OOS_WIN_RATE}% minimum.`
      );
    }

    if (combinedStrength < minThreshold) {
      noTradeReasons.push(
        `Combined confluence strength ${combinedStrength}/100 is below ${params.riskPreset.toLowerCase()} gate (${minThreshold}).`
      );
    }

    const finalDirection: SignalDirection =
      noTradeReasons.length === 0 && (ruleDir === 'UP' || ruleDir === 'DOWN')
        ? ruleDir
        : 'NO TRADE';

    const bias1m = sig.timeframeBiases.find((b) => b.timeframe === '1m')?.direction ?? 'NEUTRAL';
    const bias5m = sig.timeframeBiases.find((b) => b.timeframe === '5m')?.direction ?? 'NEUTRAL';
    const bias15m = sig.timeframeBiases.find((b) => b.timeframe === '15m')?.direction ?? 'NEUTRAL';

    const lastBar = closed1m[closed1m.length - 1];
    const bbPctB = sig.indicators.bbPercentB ?? 0.5;
    const nearBollingerEdge: MarketStructureSnapshot['nearBollingerEdge'] =
      bbPctB >= 0.9 ? 'UPPER' : bbPctB <= 0.1 ? 'LOWER' : 'NONE';

    const structureSnapshot: MarketStructureSnapshot = {
      structure:
        sig.structure === 'BULLISH_HH_HL'
          ? 'HH/HL'
          : sig.structure === 'BEARISH_LH_LL'
            ? 'LH/LL'
            : 'RANGE',
      trendBias: mapBias(bias15m !== 'NEUTRAL' ? bias15m : bias5m),
      supportLevels: sig.supportLevels,
      resistanceLevels: sig.resistanceLevels,
      nearSupport:
        sig.supportLevels.length > 0 &&
        Math.abs(lastBar.close - sig.supportLevels[sig.supportLevels.length - 1]) <=
          (sig.indicators.atr14 ?? lastBar.close * 0.001) * 1.5,
      nearResistance:
        sig.resistanceLevels.length > 0 &&
        Math.abs(lastBar.close - sig.resistanceLevels[0]) <=
          (sig.indicators.atr14 ?? lastBar.close * 0.001) * 1.5,
      nearBollingerEdge,
      breakout: 'NONE',
    };

    const patterns: DetectedPattern[] = sig.patterns.map((name) => ({
      name,
      bias: /Bear|Shooting|Evening/i.test(name)
        ? 'BEARISH'
        : /Bull|Hammer|Morning/i.test(name)
          ? 'BULLISH'
          : 'NEUTRAL',
      atZone:
        structureSnapshot.nearSupport ||
        structureSnapshot.nearResistance ||
        nearBollingerEdge !== 'NONE',
      points: 2,
    }));

    const localExplanation =
      finalDirection === 'NO TRADE'
        ? `NO TRADE (${sig.regime} regime): ${noTradeReasons[0] ?? 'Waiting for stronger multi-timeframe & ML confluence.'}`
        : `${finalDirection} signal (${combinedStrength}/100) in ${sig.regime} regime: 1m/5m/15m aligned ${finalDirection}, ML predicts ${(
            mlPrediction.probUp * 100
          ).toFixed(1)}% UP (${mlPrediction.testAccuracy.toFixed(1)}% OOS model acc), OOS test win rate ${report.testWinRate.toFixed(
            1
          )}%.`;

    const signal: SignalResult = {
      pairId: sig.pairId,
      symbol: sig.symbol,
      candleTime: lastBar.time,
      direction: finalDirection,
      strength: combinedStrength,
      regime: sig.regime,
      entryPrice: lastBar.close,
      suggestedExpiry: report.bestExpirySuggestion ?? sig.suggestedExpiry,
      indicators: sig.indicators,
      structure: structureSnapshot,
      patterns,
      mlPrediction,
      breakdown: {
        ruleConfluenceScore: ruleScore,
        mlAlignmentScore,
        regimeFitScore,
        oosEdgeScore,
        mtf1mBias: mapBias(bias1m),
        mtf5mBias: mapBias(bias5m),
        mtf15mBias: mapBias(bias15m),
      },
      oosWinRate: report.testWinRate,
      oosStatus: report.status,
      liveWinRate30: params.liveWinRate30,
      pairPaused: params.pairPaused,
      reasons: sig.reasons,
      noTradeReasons,
      localExplanation,
      locked: false,
      lockedAt: null,
      computedAt: Date.now(),
    };

    return Promise.resolve({
      report: shouldTrain ? report : null,
      signal,
    });
  }
}

export const analysisWorker = new AnalysisWorkerClient();
