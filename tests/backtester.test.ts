import { describe, expect, it } from 'vitest';
import { computeIndicatorSeries } from '../src/engine/indicators';
import { computeLiveAccuracyBreakdowns, computePairLiveAccuracy, resolvePendingSignalsWithCandles } from '../src/engine/liveTracker';
import { predictWithLogisticModel, trainWalkForwardLogisticModel } from '../src/engine/mlEngine';
import { runPairWalkForwardValidation } from '../src/engine/optimizer';
import { Candle, LiveSignalRecord } from '../src/types/trading';

function makeRealisticSeries(count: number, basePrice = 200): Candle[] {
  const baseTime = 1700000000;
  const out: Candle[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const trend = Math.sin(i * 0.03) * 0.45 + 0.08;
    const noise = ((i * 17) % 11 - 5) * 0.06;
    const open = price;
    const close = Number(Math.max(10, open + trend + noise).toFixed(4));
    const high = Number((Math.max(open, close) + 0.35).toFixed(4));
    const low = Number((Math.min(open, close) - 0.35).toFixed(4));
    out.push({
      time: baseTime + i * 60,
      open,
      high,
      low,
      close,
      volume: 100 + ((i * 13) % 80),
    });
    price = close;
  }
  return out;
}

describe('Walk-Forward ML, Auto-Optimizer & Live Accuracy Tracker', () => {
  it('trains gradient-descent logistic regression with strict 70/30 split and outputs bounded probabilities', () => {
    const candles = makeRealisticSeries(500, 150);
    const series = computeIndicatorSeries(candles);
    const model = trainWalkForwardLogisticModel(candles, series, 2);

    expect(model).not.toBeNull();
    expect(model!.trainSamples).toBeGreaterThan(200);
    expect(model!.testSamples).toBeGreaterThan(80);

    const pred = predictWithLogisticModel(model, candles, series, candles.length - 1);
    expect(pred.modelReady).toBe(true);
    expect(pred.probUp).toBeGreaterThan(0);
    expect(pred.probUp).toBeLessThan(1);
    expect(Math.abs(pred.probUp + pred.probDown - 1)).toBeLessThan(0.01);
  });

  it('produces walk-forward validation report with 54.1% break-even benchmark and strict TRADABLE rule', () => {
    const candles1m = makeRealisticSeries(900, 220);
    const candles5m = makeRealisticSeries(240, 220);
    const candles15m = makeRealisticSeries(120, 220);

    const { report } = runPairWalkForwardValidation({
      pairId: 'SOLUSDT',
      symbol: 'SOL/USDT',
      candles1m,
      candles5m,
      candles15m,
      selectedExpiryMinutes: 2,
    });

    expect(report.breakEvenWinRate).toBe(54.1);
    expect(['1m', '2m', '3m', '5m']).toContain(report.bestExpirySuggestion);
    const expectedTradable = report.testWinRate > 56 && report.testTrades >= 30;
    expect(report.status).toBe(expectedTradable ? 'TRADABLE' : 'NOT_RECOMMENDED');
  });

  it('auto-resolves pending signals from real candle closes and pauses pairs < 52% over last 30 trades', () => {
    const candles = makeRealisticSeries(40, 100);
    const entryBar = candles[10];
    const expiryBar = candles[12]; // 2m later

    const pending: LiveSignalRecord = {
      id: 'sig-1',
      pairId: 'BTCUSDT',
      symbol: 'BTC/USDT',
      direction: expiryBar.close > entryBar.close ? 'UP' : 'DOWN',
      strength: 78,
      entryPrice: entryBar.close,
      candleTime: entryBar.time,
      issuedAt: entryBar.time * 1000,
      expiryMinutes: 2,
      resolveAt: entryBar.time + 180,
      regime: 'TRENDING',
      hourUtc: 10,
      mlProbUp: 0.6,
      oosWinRate: 58,
      broker: 'Quotex',
      marketMode: 'LIVE',
      explanation: 'Test',
      reasons: [],
      status: 'PENDING',
    };

    const resolved = resolvePendingSignalsWithCandles(
      [pending],
      { BTCUSDT: { '1m': candles } },
      entryBar.time + 240
    );

    expect(resolved.changed).toBe(true);
    expect(resolved.updated[0].status).toBe('WIN');

    // Build 30 losing/mixed records (<52% win rate: 14 wins, 16 losses = 46.7%)
    const thirtyRecords: LiveSignalRecord[] = Array.from({ length: 30 }, (_, idx) => ({
      ...pending,
      id: `rec-${idx}`,
      issuedAt: 1700000000000 + idx * 60000,
      status: idx < 14 ? 'WIN' : 'LOSS',
    }));

    const acc = computePairLiveAccuracy(thirtyRecords, 'BTCUSDT');
    expect(acc.last30Count).toBe(30);
    expect(acc.last30WinRate).toBe(46.7);
    expect(acc.isAutoPaused).toBe(true);

    const breakdowns = computeLiveAccuracyBreakdowns(thirtyRecords);
    expect(breakdowns.byRegime.length).toBe(1);
    expect(breakdowns.byHour.length).toBe(1);
  });
});
