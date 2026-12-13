import { describe, expect, it } from 'vitest';
import request from 'node:http';
import { createSignalAnalyzerApp, setYahooBlockedForTest } from '../server';

async function callApp(path: string, method = 'GET', body?: unknown) {
  const app = createSignalAnalyzerApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const res = await new Promise<{ status: number; json: any }>((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = request.request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          headers: payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : undefined,
        },
        (response) => {
          let data = '';
          response.on('data', (chunk) => {
            data += chunk;
          });
          response.on('end', () => {
            try {
              resolve({ status: response.statusCode ?? 500, json: JSON.parse(data || '{}') });
            } catch {
              resolve({ status: response.statusCode ?? 500, json: {} });
            }
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
    return res;
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Express API Routes', () => {
  it('returns health status cleanly with Ahsan FX brand', async () => {
    const res = await callApp('/api/health');
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.brand).toBe('Ahsan FX');
  });

  it('fetches live crypto candles or returns explicit 502 error', async () => {
    const res = await callApp('/api/crypto/candles?symbol=BTCUSDT&interval=1m&limit=60');
    if (res.status === 200) {
      expect(res.json.source).toBe('BINANCE_REST');
      expect(Array.isArray(res.json.candles)).toBe(true);
      expect(res.json.candles.length).toBeGreaterThan(0);
    } else {
      expect(res.status).toBe(502);
      expect(res.json.source).toBe('ERROR');
    }
  });

  it('never returns DEMO_REQUIRED on /api/forex/candles; fetches live forex or returns explicit network error', async () => {
    const prevKey = process.env.TWELVE_DATA_API_KEY;
    delete process.env.TWELVE_DATA_API_KEY;
    try {
      const res = await callApp('/api/forex/candles?symbol=EUR/USD&interval=1m');
      expect(res.json.source).not.toBe('DEMO_REQUIRED');
      if (res.status === 200) {
        expect(res.json.source).toBe('LIVE_FOREX');
        expect(Array.isArray(res.json.candles)).toBe(true);
      } else {
        expect(res.status).toBe(502);
        expect(res.json.source).toBe('ERROR');
        expect(typeof res.json.error).toBe('string');
      }
    } finally {
      if (prevKey) process.env.TWELVE_DATA_API_KEY = prevKey;
    }
  });

  it('rejects invalid candle intervals with 400', async () => {
    const res = await callApp('/api/crypto/candles?symbol=BTCUSDT&interval=2h');
    expect(res.status).toBe(400);
  });

  it('returns 503 when Gemini key is absent on /api/explain-signal instead of faking explanations', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const res = await callApp('/api/explain-signal', 'POST', {
        symbol: 'BTC/USDT',
        direction: 'UP',
        strength: 78,
      });
      expect(res.status).toBe(503);
      expect(res.json.error).toContain('GEMINI_API_KEY');
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('fetches live forex spot ticker (AUD/USD) via multi-provider ECN/scanner fallbacks', async () => {
    const res = await callApp('/api/forex/ticker?symbol=AUD/USD');
    if (res.status === 200) {
      expect(res.json.source).toBe('LIVE_FOREX');
      expect(typeof res.json.price).toBe('number');
      expect(res.json.price).toBeGreaterThan(0);
    } else {
      expect(res.status).toBe(502);
      expect(res.json.source).toBe('ERROR');
    }
  });

  it('keeps all 6 Forex pairs operational across 1m, 5m, 15m and tickers when Yahoo is 429-blocked', async () => {
    setYahooBlockedForTest(60_000);
    try {
      const pairs = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CAD', 'EUR/JPY'];
      for (const sym of pairs) {
        const res1m = await callApp(`/api/forex/candles?symbol=${encodeURIComponent(sym)}&interval=1m&outputsize=1000`);
        expect(res1m.status).toBe(200);
        expect(res1m.json.source).toBe('LIVE_FOREX');
        expect(res1m.json.candles.length).toBeGreaterThanOrEqual(60);

        const resTicker = await callApp(`/api/forex/ticker?symbol=${encodeURIComponent(sym)}`);
        expect(resTicker.status).toBe(200);
        expect(resTicker.json.source).toBe('LIVE_FOREX');
        expect(resTicker.json.price).toBeGreaterThan(0);

        // Verify candles are seamlessly aligned to institutional live spot (no multi-percent jump)
        const lastClose = res1m.json.candles[res1m.json.candles.length - 1].close;
        const prevClose = res1m.json.candles[res1m.json.candles.length - 2].close;
        const spotDiffPct = Math.abs(lastClose - resTicker.json.price) / resTicker.json.price;
        const barJumpPct = Math.abs(lastClose - prevClose) / prevClose;
        expect(spotDiffPct).toBeLessThan(0.01);
        expect(barJumpPct).toBeLessThan(0.01);
      }

      // 5m and 15m should serve seamlessly (pre-warmed from 1m) without error
      const res5m = await callApp(`/api/forex/candles?symbol=${encodeURIComponent('AUD/USD')}&interval=5m&outputsize=1000`);
      const res15m = await callApp(`/api/forex/candles?symbol=${encodeURIComponent('AUD/USD')}&interval=15m&outputsize=1000`);
      expect(res5m.status).toBe(200);
      expect(res15m.status).toBe(200);
      expect(res5m.json.candles.length).toBeGreaterThanOrEqual(25);
      expect(res15m.json.candles.length).toBeGreaterThanOrEqual(25);
    } finally {
      setYahooBlockedForTest(0);
    }
  }, 30000);

  it('computes full MTF quantitative backend analytics on /api/analytics/market-snapshot and /api/analytics/signal', async () => {
    const snap = await callApp('/api/analytics/market-snapshot');
    expect(snap.status).toBe(200);
    expect(snap.json.ok).toBe(true);
    expect(snap.json.brand).toBe('Ahsan FX');
    expect(Array.isArray(snap.json.pairs)).toBe(true);
    expect(snap.json.pairs.length).toBeGreaterThanOrEqual(4);
    expect(typeof snap.json.summary?.totalTracked).toBe('number');
    expect(typeof snap.json.summary?.avgAdx).toBe('number');
    expect(typeof snap.json.summary?.avgChoppiness).toBe('number');
    expect(typeof snap.json.pairs[0].adx).toBe('number');
    expect(typeof snap.json.pairs[0].choppiness).toBe('number');
    expect(['UP', 'DOWN']).toContain(snap.json.pairs[0].supertrendDir);
    expect(['A+', 'A', 'B', 'C']).toContain(snap.json.pairs[0].qualityGrade);
    expect(typeof snap.json.pairs[0].strength).toBe('number');

    const pairSig = await callApp('/api/analytics/signal?pairId=AUDUSD&timeframe=5s&risk=MODERATE');
    expect(pairSig.status).toBe(200);
    expect(pairSig.json.ok).toBe(true);
    expect(pairSig.json.signal.symbol).toBe('AUD/USD');
    expect(pairSig.json.signal.timeframe).toBe('5s');
    expect(['UP', 'DOWN', 'NO TRADE']).toContain(pairSig.json.signal.direction);
    expect(['A+', 'A', 'B', 'C']).toContain(pairSig.json.signal.qualityGrade);
    expect(['STRONG_TREND', 'TRENDING', 'MIXED', 'CHOPPY']).toContain(pairSig.json.signal.marketRegime);
    expect(typeof pairSig.json.signal.convictionMargin).toBe('number');
    expect(typeof pairSig.json.signal.efficiencyRatio).toBe('number');
    expect(typeof pairSig.json.backtestHealth?.breakEvenWinRate).toBe('number');
  }, 30000);
});
