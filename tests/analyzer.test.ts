import { describe, expect, it } from 'vitest';
import { analyzeMarketSignal, rankPairs } from '../src/engine/analyzer';
import { getNewsRiskStatus } from '../src/engine/calendar';
import { BROKER_CHOICES, DEFAULT_INDICATOR_PARAMS, TRADING_PAIRS } from '../src/engine/constants';
import {
  computeChoppinessIndex,
  computeSupertrendBias,
  detectCandlestickPatterns,
  extractLatestIndicators,
} from '../src/engine/indicators';
import {
  deriveSubMinuteFrom1mCandles,
  effectiveNearCloseSeconds,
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

describe('Ahsan FX Engine', () => {
  const btc = TRADING_PAIRS[0];
  const eurusd = TRADING_PAIRS.find((p) => p.id === 'EURUSD')!;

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

  it('evaluates 5s turbo micro-momentum impulses with sub-second recentTicks', () => {
    const c5sBull = buildTrendingCandles(240, 88000, 0.0004, 5);
    const c30sBull = buildTrendingCandles(120, 87800, 0.0006, 30);
    const c1mBull = buildTrendingCandles(90, 87500, 0.0012, 60);
    const nowMs = Date.now();

    const sig = analyzeMarketSignal({
      pair: btc,
      timeframe: '5s',
      mtfCandles: { '5s': c5sBull, '30s': c30sBull, '1m': c1mBull },
      riskLevel: 'MODERATE',
      nowMs,
      customEvents: [],
      recentTicks: [
        { price: 88100, timeMs: nowMs - 4000 },
        { price: 88112, timeMs: nowMs - 3000 },
        { price: 88128, timeMs: nowMs - 2000 },
        { price: 88145, timeMs: nowMs - 1000 },
      ],
    });

    expect(sig.bestDirection).toBe('UP');
    expect(sig.strength).toBeGreaterThanOrEqual(50);
  });

  it('filters out low-momentum false breakouts and tick snapback traps on 5s timeframe', () => {
    const c5s = buildTrendingCandles(240, 88000, 0.00035, 5);
    const prevHigh = Math.max(...c5s.slice(-14, -1).map((c) => c.high));
    // Construct a classic bull-trap bar: pokes above prior 12-bar high with weak body, long upper rejection wick & closes back below
    const last = c5s[c5s.length - 1];
    c5s[c5s.length - 1] = {
      ...last,
      open: prevHigh * 0.9996,
      high: prevHigh * 1.0018,
      low: prevHigh * 0.9993,
      close: prevHigh * 0.9997,
      volume: 40, // low volume participation
    };
    const c30s = buildTrendingCandles(120, 87800, 0.0005, 30);
    const c1m = buildTrendingCandles(90, 87500, 0.0009, 60);
    const nowMs = Date.now();

    const trapSig = analyzeMarketSignal({
      pair: btc,
      timeframe: '5s',
      mtfCandles: { '5s': c5s, '30s': c30s, '1m': c1m },
      riskLevel: 'AGGRESSIVE',
      nowMs,
      customEvents: [],
      // 12s ticks initially climbed, last 4s reversed sharply downward
      recentTicks: [
        { price: prevHigh * 0.9992, timeMs: nowMs - 10000 },
        { price: prevHigh * 1.001, timeMs: nowMs - 7000 },
        { price: prevHigh * 1.0006, timeMs: nowMs - 4000 },
        { price: prevHigh * 1.0, timeMs: nowMs - 2500 },
        { price: prevHigh * 0.9995, timeMs: nowMs - 1000 },
      ],
    });

    expect(trapSig.direction).toBe('NO TRADE');
    expect(trapSig.falseBreakoutFiltered).toBe(true);
    expect(trapSig.breakoutQuality).toBe('FALSE_TRAP');
  });

  it('detects liquidity stop-hunt sweeps and filters extreme ATR overextension chases', () => {
    const base = buildTrendingCandles(180, 1.08, 0.00025, 60);
    const higher = buildTrendingCandles(80, 1.05, 0.0004, 300);
    const macro = buildTrendingCandles(60, 1.03, 0.0006, 900);
    const stretched = [...base];
    const last = stretched[stretched.length - 1];
    // Simulate extreme parabolic spike >3 ATR above EMA21 without breakout confirmation
    stretched[stretched.length - 1] = {
      ...last,
      open: last.close,
      high: last.close * 1.015,
      low: last.close * 0.999,
      close: last.close * 1.002,
    };

    const sig = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': stretched, '5m': higher, '15m': macro },
      riskLevel: 'MODERATE',
      customEvents: [],
    });

    expect(sig.falseBreakoutFiltered).toBe(true);
    expect(['FALSE_TRAP', 'NONE', 'CONFIRMED']).toContain(sig.breakoutQuality);
  });

  it('ignores noisy underdeveloped forming candle when reading patterns and avoids buying 5+ bar exhaustion tops', () => {
    const base = buildTrendingCandles(180, 1.08, 0.0002, 60);
    const higher = buildTrendingCandles(80, 1.06, 0.0003, 300);
    const macro = buildTrendingCandles(60, 1.04, 0.0005, 900);

    // Construct 6 straight bullish bars pushing RSI high, followed by tiny 2-sec underdeveloped candle
    const series = [...base];
    let p = series[series.length - 1].close;
    const t0 = series[series.length - 1].time;
    for (let i = 1; i <= 6; i++) {
      const open = p;
      const close = open * 1.0018;
      series.push({
        time: t0 + i * 60,
        open,
        high: close * 1.0002,
        low: open * 0.9999,
        close,
        volume: 220,
      });
      p = close;
    }
    // Tiny underdeveloped forming bar (<0.22 ATR)
    series.push({
      time: t0 + 7 * 60,
      open: p,
      high: p * 1.00001,
      low: p * 0.99999,
      close: p * 1.000005,
      volume: 10,
    });

    const sig = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': series, '5m': higher, '15m': macro },
      riskLevel: 'MODERATE',
      customEvents: [],
    });

    expect(sig.patterns).not.toContain('Doji');
    expect(sig.direction).toBe('NO TRADE');
  });

  it('computes Choppiness Index and Supertrend accurately for trend vs sideways chop', () => {
    const bull = buildTrendingCandles(120, 1.08, 0.0008, 60);
    const bear = buildTrendingCandles(120, 1.12, -0.0008, 60);
    const chop = buildChoppyCandles(120, 1.09, 60);

    expect(computeChoppinessIndex(chop, 14)).toBeGreaterThanOrEqual(61.8);
    expect(computeChoppinessIndex(bull, 14)).toBeLessThan(55);
    expect(computeSupertrendBias(bull, 10, 2.5).direction).toBe('UP');
    expect(computeSupertrendBias(bear, 10, 2.5).direction).toBe('DOWN');

    const snap = extractLatestIndicators(bull, DEFAULT_INDICATOR_PARAMS);
    expect(snap.supertrendDir).toBe('UP');
    expect(snap.choppiness).not.toBeNull();

    const sig = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': bull, '5m': bull, '15m': bull },
      riskLevel: 'MODERATE',
      customEvents: [],
    });
    expect(['A+', 'A', 'B', 'C']).toContain(sig.qualityGrade);
    expect(['STRONG_TREND', 'TRENDING', 'MIXED', 'CHOPPY']).toContain(sig.marketRegime);
    expect(typeof sig.convictionMargin).toBe('number');
    expect(sig.convictionMargin!).toBeGreaterThan(0);
  });

  it('includes expanded global binary and digital options brokers', () => {
    for (const broker of [
      'Quotex',
      'Pocket Option',
      'Deriv',
      'ExpertOption',
      'Binarium',
      'RaceOption',
      'IQCent',
      'CloseOption',
      'Nadex',
      'Finmax',
      'Spectre.ai',
      'BinaryCent',
      'VideForex',
      'Exness',
      'FBS',
      'InstaForex',
      'FP Markets',
      'Pepperstone',
    ]) {
      expect(BROKER_CHOICES).toContain(broker);
    }
    expect(BROKER_CHOICES[BROKER_CHOICES.length - 1]).toBe('Other');
  });

  it('blocks chasing 3+ extended same-direction candles without pullback or confirmed breakout', () => {
    const base = buildTrendingCandles(160, 1.08, 0.00025, 60);
    const higher = buildTrendingCandles(80, 1.06, 0.0004, 300);
    const macro = buildTrendingCandles(60, 1.04, 0.0006, 900);
    const series = [...base];
    let p = series[series.length - 1].close;
    const t0 = series[series.length - 1].time;
    // Build a pullback followed by 4 extended green candles pushing >1 ATR above EMA21 with weak volume
    for (let i = 1; i <= 4; i++) {
      const open = p;
      const close = open * 1.0014;
      series.push({
        time: t0 + i * 60,
        open,
        high: close * 1.0002,
        low: open * 0.9999,
        close,
        volume: 80, // not a high-volume breakout
      });
      p = close;
    }

    const sig = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': series, '5m': higher, '15m': macro },
      riskLevel: 'MODERATE',
      customEvents: [],
    });

    expect(sig.direction).toBe('NO TRADE');
    expect(
      sig.reasons.some((r) => /consecutive extended|Overextended|exhaustion|stretch|margin/i.test(r))
    ).toBe(true);
  });

  it('triggers clean UP entry on aligned 5s turbo trend with healthy pullbacks and live tick acceleration', () => {
    const c5s = buildTrendingCandles(240, 88000, 0.00045, 5);
    const prevClose = c5s[c5s.length - 2].close;
    // Construct a fresh pullback-flip bar right after the periodic pullback so it does not chase a 4-bar streak
    c5s[c5s.length - 2] = {
      ...c5s[c5s.length - 2],
      open: prevClose * 1.0004,
      high: prevClose * 1.0005,
      low: prevClose * 0.9998,
      close: prevClose,
    };
    c5s[c5s.length - 1] = {
      ...c5s[c5s.length - 1],
      open: prevClose,
      high: prevClose * 1.0011,
      low: prevClose * 0.9999,
      close: prevClose * 1.001,
      volume: 420,
    };
    const c30s = buildTrendingCandles(120, 87600, 0.0006, 30);
    const c1m = buildTrendingCandles(100, 87000, 0.0009, 60);
    const nowMs = Date.now();

    const sig = analyzeMarketSignal({
      pair: btc,
      timeframe: '5s',
      mtfCandles: { '5s': c5s, '30s': c30s, '1m': c1m },
      riskLevel: 'MODERATE',
      nowMs,
      customEvents: [],
      recentTicks: [
        { price: prevClose, timeMs: nowMs - 4000 },
        { price: prevClose * 1.0003, timeMs: nowMs - 2800 },
        { price: prevClose * 1.0007, timeMs: nowMs - 1400 },
        { price: prevClose * 1.001, timeMs: nowMs - 300 },
      ],
    });

    expect(sig.bestDirection).toBe('UP');
    expect(sig.strength).toBeGreaterThanOrEqual(70);
    expect(['STRONG_TREND', 'TRENDING']).toContain(sig.marketRegime);
  });

  it('rejects weak indecisive candle bodies (<46% range) and unconfirmed 5m/15m MTF alignment on 1m MODERATE', () => {
    const bull1m = buildTrendingCandles(160, 1.08, 0.0007, 60);
    // Replace final 1m candle with weak spinning top body (~25% of range)
    const weakLast = bull1m[bull1m.length - 1];
    bull1m[bull1m.length - 1] = {
      ...weakLast,
      open: weakLast.close * 0.9999,
      high: weakLast.close * 1.0005,
      low: weakLast.close * 0.9995,
      close: weakLast.close * 1.0001,
    };
    const chop5m = buildChoppyCandles(80, 1.08, 300);
    const bull15m = buildTrendingCandles(60, 1.06, 0.0014, 900);

    const sig = analyzeMarketSignal({
      pair: eurusd,
      timeframe: '1m',
      mtfCandles: { '1m': bull1m, '5m': chop5m, '15m': bull15m },
      riskLevel: 'MODERATE',
      customEvents: [],
    });

    expect(sig.direction).toBe('NO TRADE');
    expect(
      sig.reasons.some((r) => /Weak indecisive candle body|Higher-timeframe trend|Supertrend/i.test(r))
    ).toBe(true);
  });
});
