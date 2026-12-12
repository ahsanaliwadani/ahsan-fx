import { describe, expect, it } from 'vitest';
import request from 'node:http';
import { createSignalAnalyzerApp } from '../server';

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
});
