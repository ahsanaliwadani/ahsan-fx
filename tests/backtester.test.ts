import { describe, expect, it } from 'vitest';
import { runStrategyBacktest } from '../src/engine/backtester';
import { DEFAULT_INDICATOR_PARAMS, TRADING_PAIRS } from '../src/engine/constants';
import { Candle } from '../src/types/trading';

function makeRealisticSeries(count: number, basePrice = 200): Candle[] {
  const baseTime = 1_700_000_000;
  const out: Candle[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const trend = Math.sin(i * 0.03) * 0.45 + 0.08;
    const noise = (((i * 17) % 11) - 5) * 0.06;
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

describe('Ahsan FX Backtester Engine', () => {
  it('computes honest break-even benchmark (54.1% at 85% payout) and strategy stats', () => {
    const sol = TRADING_PAIRS.find((p) => p.id === 'SOLUSDT')!;
    const candles = makeRealisticSeries(420, 180);

    const res = runStrategyBacktest({
      pair: sol,
      timeframe: '1m',
      candles,
      riskLevel: 'MODERATE',
      params: DEFAULT_INDICATOR_PARAMS,
      stepBars: 2,
    });

    expect(res.pairId).toBe('SOLUSDT');
    expect(res.breakEvenWinRate).toBe(54.1);
    expect(res.candlesTested).toBe(candles.length);
    expect(res.totalTrades).toBe(res.wins + res.losses);
    expect(res.recommended).toBe(res.totalTrades >= 5 && res.winRate >= 55);
  });

  it('returns empty metrics cleanly when insufficient bars are supplied', () => {
    const btc = TRADING_PAIRS[0];
    const shortSeries = makeRealisticSeries(40, 65000);

    const res = runStrategyBacktest({
      pair: btc,
      timeframe: '1m',
      candles: shortSeries,
    });

    expect(res.totalTrades).toBe(0);
    expect(res.recommended).toBe(false);
    expect(res.equityCurve).toEqual([]);
  });

  it('supports sub-minute 5s backtesting with aggregated 30s and 1m MTF structure', () => {
    const btc = TRADING_PAIRS[0];
    const baseTime = 1_700_000_000;
    const candles5s: Candle[] = [];
    let price = 65000;
    for (let i = 0; i < 600; i++) {
      const open = price;
      const close = Number((open + Math.sin(i * 0.05) * 14 + 3.5).toFixed(2));
      candles5s.push({
        time: baseTime + i * 5,
        open,
        high: Math.max(open, close) + 4,
        low: Math.min(open, close) - 4,
        close,
        volume: 120 + (i % 50),
      });
      price = close;
    }

    const res = runStrategyBacktest({
      pair: btc,
      timeframe: '5s',
      candles: candles5s,
      riskLevel: 'AGGRESSIVE',
      stepBars: 6,
    });

    expect(res.timeframe).toBe('5s');
    expect(res.expiryBars).toBe(1);
    expect(res.candlesTested).toBe(600);
  });
});
