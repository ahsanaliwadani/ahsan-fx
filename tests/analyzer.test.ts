import { describe, expect, it } from 'vitest';
import { analyzeMarketSignal, rankPairs } from '../src/engine/analyzer';
import { getNewsRiskStatus } from '../src/engine/calendar';
import { DEFAULT_INDICATOR_PARAMS, CORE_PAIRS } from '../src/engine/constants';
import { detectCandlestickPatterns, extractLatestIndicators } from '../src/engine/indicators';
import {
  deriveSubMinuteFrom1mCandles,
  effectiveNearCloseSeconds,
  nextSimulatedTick,
} from '../src/services/demoFeed';
import { Candle, EconomicEvent } from '../src/types/trading';

function buildTrendingCandles(count: number, startPrice: number, stepPct: number, tfSec = 60): Candle[] {
  const startSec = 1_700_000_000;
  const candles: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const open = price;
    const pulse = i % 5 === 0 ? -stepPct * 0.45 : stepPct * 1.25;
    const close = open * (1 + pulse);
    const high = Math.max(open, close) * (1 + Math.abs(stepPct) * 0.4);
    const low = Math.min(open, close) * (1 - Math.abs(stepPct) * 0.4);
    candles.push({
      time: startSec + i * tfSec,
      open,
      high,
      low,
      close,
      volume: 250,
    });
    price = close;
  }
  return candles;
}

function buildChoppyCandles(count: number, centerPrice: number, tfSec = 60): Candle[] {
  const startSec = 1_700_000_000;
  const candles: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const swing = i % 2 === 0 ? 0.0003 : -0.0003;
    const open = centerPrice * (1 - swing * 0.5);
    const close = centerPrice * (1 + swing * 0.5);
    const high = Math.max(open, close) * 1.0002;
    const low = Math.min(open, close) * 0.9998;
    candles.push({
      time: startSec + i * tfSec,
      open,
      high,
      low,
      close,
      volume: 100,
    });
  }
  return candles;
}

describe('SignalDesk AI Analyzer Engine', () => {
  const btc = CORE_PAIRS[0];
  const eurusd = CORE_PAIRS.find((p) => p.id === 'EURUSDT')!;

  it('computes all technicalindicators metrics and weighted 30/25/20/15/10 score', () => {
    const candles = buildTrendingCandles(260, 50000, 0.0012);
    const snap = extractLatestIndicators(candles, DEFAULT_INDICATOR_PARAMS);

    expect(snap.ema9).not.toBeNull();
    expect(snap.ema21).not.toBeNull();
    expect(snap.ema50).not.toBeNull();
    expect(snap.ema200).not.toBeNull();
    expect(snap.atr).not.toBeNull();
    expect(snap.atrBaseline).not.toBeNull();
    expect(snap.adx).not.toBeNull();

    const sig = analyzeMarketSignal({
      pair: btc,
      timeframe: '1m',
      mtfCandles: { '1m': candles },
      riskLevel: 'MODERATE',
      customEvents: [],
    });

    const totalWeight = sig.categories.reduce((acc, c) => acc + c.weight, 0);
    expect(totalWeight).toBe(100);
    expect(sig.minStrengthRequired).toBe(70);
  });

  it('outputs NO TRADE in choppy low-ADX markets and respects Conservative 80 threshold', () => {
    const choppy1m = buildChoppyCandles(260, 1.085, 60);
    const choppy5m = buildChoppyCandles(120, 1.085, 300);
    const choppy15m = buildChoppyCandles(80, 1.085, 900);

    const signal = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': choppy1m, '5m': choppy5m, '15m': choppy15m },
      riskLevel: 'CONSERVATIVE',
      customEvents: [],
    });

    expect(signal.direction).toBe('NO TRADE');
    expect(signal.minStrengthRequired).toBe(80);
    expect(signal.reasons.some((r) => r.includes('ADX') || r.includes('strength'))).toBe(true);
  });

  it('blocks signals during high-impact news windows (+/-15m)', () => {
    const c1m = buildTrendingCandles(260, 1.08, 0.0005, 60);
    const c5m = buildTrendingCandles(120, 1.07, 0.001, 300);
    const c15m = buildTrendingCandles(80, 1.06, 0.0015, 900);
    const nowMs = c1m[c1m.length - 1].time * 1000;

    const events: EconomicEvent[] = [
      {
        id: 'test-nfp',
        timeUtc: Math.floor(nowMs / 1000) + 300,
        currency: 'USD',
        title: 'US Non-Farm Payrolls',
        impact: 'HIGH',
        forecast: '190K',
        previous: '180K',
      },
    ];

    expect(getNewsRiskStatus(eurusd, nowMs, events).blocked).toBe(true);

    const signal = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': c1m, '5m': c5m, '15m': c15m },
      nowMs,
      customEvents: events,
    });

    expect(signal.direction).toBe('NO TRADE');
    expect(signal.newsWarning.blocked).toBe(true);
  });

  it('detects bullish engulfing and pin bar candlestick patterns', () => {
    const base = buildChoppyCandles(10, 100, 60);
    const engulf: Candle[] = [
      ...base.slice(0, -2),
      { time: 1700000540, open: 101, high: 101.2, low: 99.8, close: 100, volume: 100 },
      { time: 1700000600, open: 99.9, high: 101.6, low: 99.7, close: 101.5, volume: 220 },
    ];
    expect(detectCandlestickPatterns(engulf).patterns).toContain('Bullish Engulfing');

    const pin: Candle[] = [
      ...base.slice(0, -1),
      { time: 1700000600, open: 100.1, high: 100.25, low: 98.4, close: 100.2, volume: 180 },
    ];
    expect(detectCandlestickPatterns(pin).patterns.some((p) => /Pin Bar|Hammer/i.test(p))).toBe(true);
  });

  it('ranks pairs sorted by Strength descending', () => {
    const c1m = buildTrendingCandles(260, 95000, 0.0009, 60);
    const c5m = buildTrendingCandles(120, 94000, 0.0014, 300);
    const c15m = buildTrendingCandles(80, 93000, 0.0018, 900);
    const sigStrong = analyzeMarketSignal({
      pair: btc,
      timeframe: '1m',
      mtfCandles: { '1m': c1m, '5m': c5m, '15m': c15m },
      riskLevel: 'AGGRESSIVE',
      customEvents: [],
    });

    const cChop = buildChoppyCandles(260, 1.08, 60);
    const sigWeak = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': cChop, '5m': cChop, '15m': cChop },
      customEvents: [],
    });

    const ranked = rankPairs([
      { pair: eurusd, candles: cChop, signal: sigWeak, backtestWinRate: 48 },
      { pair: btc, candles: c1m, signal: sigStrong, backtestWinRate: 62 },
    ]);

    expect(ranked[0].pairId).toBe('BTCUSDT');
    expect(ranked[0].strength).toBeGreaterThanOrEqual(ranked[1].strength);
  });

  it('supports 5s and 30s turbo timeframes with sub-minute MTF confluence and calibrated entry windows', () => {
    const c1m = buildTrendingCandles(120, 95000, 0.0008, 60);
    const c30s = deriveSubMinuteFrom1mCandles(c1m, 30, btc, 240);
    const c5s = deriveSubMinuteFrom1mCandles(c1m, 5, btc, 600);

    expect(c5s.length).toBe(600);
    expect(c30s.length).toBe(240);
    expect(effectiveNearCloseSeconds('5s', 15)).toBe(2);
    expect(effectiveNearCloseSeconds('30s', 15)).toBe(6);
    expect(effectiveNearCloseSeconds('1m', 15)).toBe(15);

    const sig5s = analyzeMarketSignal({
      pair: btc,
      timeframe: '5s',
      mtfCandles: { '5s': c5s, '30s': c30s, '1m': c1m },
      riskLevel: 'AGGRESSIVE',
      customEvents: [],
    });
    expect(sig5s.timeframeBiases.map((b) => b.timeframe)).toEqual(['5s', '30s', '1m']);
    expect(['5s', '30s']).toContain(sig5s.suggestedExpiry);

    const sig30s = analyzeMarketSignal({
      pair: btc,
      timeframe: '30s',
      mtfCandles: { '30s': c30s, '1m': c1m },
      riskLevel: 'AGGRESSIVE',
      customEvents: [],
    });
    expect(sig30s.timeframeBiases.map((b) => b.timeframe)).toEqual(['30s', '1m', '5m']);
    expect(['30s', '1m']).toContain(sig30s.suggestedExpiry);
  });

  it('computes accurate UP/DOWN bestDirection aligned with EMA slope and MTF momentum', () => {
    const bull1m = buildTrendingCandles(160, 1.08, 0.0007, 60);
    const bull5m = buildTrendingCandles(80, 1.07, 0.001, 300);
    const bull15m = buildTrendingCandles(60, 1.06, 0.0014, 900);
    const sigBull = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': bull1m, '5m': bull5m, '15m': bull15m },
      customEvents: [],
    });
    expect(sigBull.bestDirection).toBe('UP');

    const bear1m = buildTrendingCandles(160, 1.12, -0.0007, 60);
    const bear5m = buildTrendingCandles(80, 1.14, -0.001, 300);
    const bear15m = buildTrendingCandles(60, 1.16, -0.0014, 900);
    const sigBear = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': bear1m, '5m': bear5m, '15m': bear15m },
      customEvents: [],
    });
    expect(sigBear.bestDirection).toBe('DOWN');
  });

  it('empowers 5s turbo micro-momentum impulses with high strength and directional continuation', () => {
    const c5sBull = buildTrendingCandles(120, 88000, 0.0002, 5);
    const c30sBull = buildTrendingCandles(80, 87800, 0.0006, 30);
    const c1mBull = buildTrendingCandles(60, 87500, 0.0012, 60);

    const sig = analyzeMarketSignal({
      pair: btc,
      timeframe: '5s',
      mtfCandles: { '5s': c5sBull, '30s': c30sBull, '1m': c1mBull },
      riskLevel: 'MODERATE',
      customEvents: [],
    });

    expect(sig.bestDirection).toBe('UP');
    expect(sig.strength).toBeGreaterThanOrEqual(60);

    const tick1 = nextSimulatedTick(btc, 88000, 0, { direction: 'UP', strength: 90 });
    expect(tick1).toBeGreaterThan(88000);

    const tick2 = nextSimulatedTick(btc, 88000, 0, { direction: 'DOWN', strength: 90 });
    expect(tick2).toBeLessThan(88000);
  });
});

