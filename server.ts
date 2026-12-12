import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const ALLOWED_INTERVALS = new Set(['1m', '5m', '15m']);

const YAHOO_FOREX_SYMBOLS: Record<string, string> = {
  'EUR/USD': 'EURUSD=X',
  'GBP/USD': 'GBPUSD=X',
  'USD/JPY': 'USDJPY=X',
  'AUD/USD': 'AUDUSD=X',
  'USD/CAD': 'USDCAD=X',
  'EUR/JPY': 'EURJPY=X',
  EURUSD: 'EURUSD=X',
  GBPUSD: 'GBPUSD=X',
  USDJPY: 'USDJPY=X',
  AUDUSD: 'AUDUSD=X',
  USDCAD: 'USDCAD=X',
  EURJPY: 'EURJPY=X',
};

const OKX_CRYPTO_SYMBOLS: Record<string, string> = {
  BTCUSDT: 'BTC-USDT',
  ETHUSDT: 'ETH-USDT',
  SOLUSDT: 'SOL-USDT',
  BNBUSDT: 'BNB-USDT',
  XRPUSDT: 'XRP-USDT',
};

function mapTwelveDataInterval(interval: string): string {
  if (interval === '1m') return '1min';
  if (interval === '5m') return '5min';
  if (interval === '15m') return '15min';
  return '1min';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

interface CandleDto {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

async function fetchCryptoCandlesWithFallbacks(symbol: string, interval: string, limit: number): Promise<{ candles: CandleDto[]; source: string }> {
  const errors: string[] = [];

  // 1. Binance Spot + Vision endpoints
  const binanceEndpoints = [
    `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
  ];
  for (const endpoint of binanceEndpoints) {
    try {
      const upstream = await fetchJsonWithTimeout(endpoint, 7000);
      if (!upstream.ok) {
        errors.push(`Binance HTTP ${upstream.status}`);
        continue;
      }
      const raw = (await upstream.json()) as unknown[];
      if (!Array.isArray(raw) || raw.length === 0) {
        errors.push('Empty Binance payload');
        continue;
      }
      const candles = raw
        .map((row) => {
          if (!Array.isArray(row) || row.length < 6) return null;
          return {
            time: Math.floor(Number(row[0]) / 1000),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5]),
          };
        })
        .filter((c): c is CandleDto => Boolean(c && Number.isFinite(c.close)));

      if (candles.length > 0) {
        return { candles, source: 'BINANCE_REST' };
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Binance network error');
    }
  }

  // 2. OKX Public Market Candles fallback
  const okxInst = OKX_CRYPTO_SYMBOLS[symbol] ?? `${symbol.replace(/USDT$/, '')}-USDT`;
  const okxLimit = Math.min(300, limit);
  try {
    const okxUrl = `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(okxInst)}&bar=${interval}&limit=${okxLimit}`;
    const upstream = await fetchJsonWithTimeout(okxUrl, 7000);
    if (upstream.ok) {
      const payload = (await upstream.json()) as { data?: string[][] };
      if (Array.isArray(payload.data) && payload.data.length > 0) {
        const candles = payload.data
          .map((row) => ({
            time: Math.floor(Number(row[0]) / 1000),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5] || 0),
          }))
          .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close))
          .sort((a, b) => a.time - b.time);
        if (candles.length > 0) {
          return { candles, source: 'BINANCE_REST' };
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'OKX network error');
  }

  // 3. Bybit Public Market Kline fallback
  const bybitInterval = interval === '15m' ? '15' : interval === '5m' ? '5' : '1';
  try {
    const bybitUrl = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${encodeURIComponent(symbol)}&interval=${bybitInterval}&limit=${Math.min(1000, limit)}`;
    const upstream = await fetchJsonWithTimeout(bybitUrl, 7000);
    if (upstream.ok) {
      const payload = (await upstream.json()) as { result?: { list?: string[][] } };
      const list = payload.result?.list;
      if (Array.isArray(list) && list.length > 0) {
        const candles = list
          .map((row) => ({
            time: Math.floor(Number(row[0]) / 1000),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5] || 0),
          }))
          .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close))
          .sort((a, b) => a.time - b.time);
        if (candles.length > 0) {
          return { candles, source: 'BINANCE_REST' };
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Bybit network error');
  }

  throw new Error(errors[0] || 'Network error: Unable to reach live crypto market feeds.');
}

async function fetchYahooForexCandles(symbol: string, interval: string, limit: number): Promise<{ candles: CandleDto[]; livePrice: number | null }> {
  const yahooTicker = YAHOO_FOREX_SYMBOLS[symbol] || YAHOO_FOREX_SYMBOLS[symbol.replace(/[^A-Z]/g, '')] || `${symbol.replace(/[^A-Z]/g, '')}=X`;
  const range = interval === '1m' ? '5d' : interval === '5m' ? '1mo' : '1mo';
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastError = 'Network error: Unable to reach live Forex feed.';

  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooTicker)}?interval=${encodeURIComponent(interval)}&range=${range}&includePrePost=true`;
    try {
      const upstream = await fetchJsonWithTimeout(url, 8000);
      if (!upstream.ok) {
        lastError = `Forex feed HTTP ${upstream.status}`;
        continue;
      }
      const payload = (await upstream.json()) as {
        chart?: {
          error?: { description?: string };
          result?: Array<{
            meta?: { regularMarketPrice?: number };
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
            };
          }>;
        };
      };

      const result = payload.chart?.result?.[0];
      if (!result || !Array.isArray(result.timestamp) || !result.indicators?.quote?.[0]) {
        lastError = payload.chart?.error?.description || 'Empty live Forex data';
        continue;
      }

      const timestamps = result.timestamp;
      const quote = result.indicators.quote[0];
      const opens = quote.open ?? [];
      const highs = quote.high ?? [];
      const lows = quote.low ?? [];
      const closes = quote.close ?? [];
      const vols = quote.volume ?? [];

      const candles: CandleDto[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        const close = closes[i];
        if (close === null || close === undefined || !Number.isFinite(close)) continue;
        const open = opens[i] ?? close;
        const high = highs[i] ?? Math.max(open, close);
        const low = lows[i] ?? Math.min(open, close);
        const volume = vols[i] ?? 100;
        candles.push({
          time: timestamps[i],
          open: Number(open),
          high: Number(high),
          low: Number(low),
          close: Number(close),
          volume: Number(volume) || 100,
        });
      }

      if (candles.length > 0) {
        return {
          candles: candles.slice(-limit),
          livePrice: typeof result.meta?.regularMarketPrice === 'number' ? result.meta.regularMarketPrice : candles[candles.length - 1].close,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error reaching Forex feed';
    }
  }

  throw new Error(lastError);
}

export function createSignalAnalyzerApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: Date.now(),
    });
  });

  // Server-side proxy for live Crypto klines (Binance -> Binance Vision -> OKX -> Bybit)
  app.get('/api/crypto/candles', async (req, res) => {
    const symbol = String(req.query.symbol || 'BTCUSDT')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const interval = String(req.query.interval || '1m');
    const limit = Math.min(1000, Math.max(50, Number(req.query.limit) || 1000));

    if (!ALLOWED_INTERVALS.has(interval)) {
      res.status(400).json({ error: 'Invalid interval. Allowed: 1m, 5m, 15m' });
      return;
    }

    try {
      const { candles, source } = await fetchCryptoCandlesWithFallbacks(symbol, interval, limit);
      res.json({
        source,
        symbol,
        interval,
        candles,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Network error: Unable to fetch live crypto candles.',
        source: 'ERROR',
      });
    }
  });

  // Fast live crypto spot ticker proxy (fallback when browser WebSocket is blocked or disconnected)
  app.get('/api/crypto/ticker', async (req, res) => {
    const symbol = String(req.query.symbol || 'BTCUSDT')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    const urls = [
      `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`,
      `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`,
    ];

    for (const url of urls) {
      try {
        const upstream = await fetchJsonWithTimeout(url, 4000);
        if (upstream.ok) {
          const data = (await upstream.json()) as { price?: string };
          const price = Number(data.price);
          if (Number.isFinite(price) && price > 0) {
            res.json({ symbol, price, timeSec: Math.floor(Date.now() / 1000), source: 'BINANCE_REST' });
            return;
          }
        }
      } catch {
        // try next endpoint
      }
    }

    try {
      const okxInst = OKX_CRYPTO_SYMBOLS[symbol] ?? `${symbol.replace(/USDT$/, '')}-USDT`;
      const upstream = await fetchJsonWithTimeout(
        `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(okxInst)}`,
        4000
      );
      if (upstream.ok) {
        const data = (await upstream.json()) as { data?: Array<{ last?: string }> };
        const price = Number(data.data?.[0]?.last);
        if (Number.isFinite(price) && price > 0) {
          res.json({ symbol, price, timeSec: Math.floor(Date.now() / 1000), source: 'BINANCE_REST' });
          return;
        }
      }
    } catch {
      // handled below
    }

    res.status(502).json({
      error: 'Network error: Unable to reach live crypto ticker feed.',
      source: 'ERROR',
    });
  });

  // Server-side proxy for real live Forex candles (no API key required via Yahoo Finance, optional Twelve Data env fallback)
  app.get('/api/forex/candles', async (req, res) => {
    const symbol = String(req.query.symbol || 'EUR/USD').trim();
    const interval = String(req.query.interval || '1m');
    const outputsize = Math.min(1000, Math.max(50, Number(req.query.outputsize) || 1000));

    if (!ALLOWED_INTERVALS.has(interval)) {
      res.status(400).json({ error: 'Invalid interval. Allowed: 1m, 5m, 15m' });
      return;
    }

    const envKey = process.env.TWELVE_DATA_API_KEY?.trim() || '';
    if (envKey) {
      const tdInterval = mapTwelveDataInterval(interval);
      const tdUrl = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
        symbol
      )}&interval=${tdInterval}&outputsize=${outputsize}&timezone=UTC&apikey=${encodeURIComponent(envKey)}`;

      try {
        const upstream = await fetchJsonWithTimeout(tdUrl, 7000);
        const payload = (await upstream.json()) as {
          status?: string;
          values?: Array<{
            datetime: string;
            open: string;
            high: string;
            low: string;
            close: string;
            volume?: string;
          }>;
        };
        if (upstream.ok && payload.status !== 'error' && Array.isArray(payload.values) && payload.values.length > 0) {
          const candles = payload.values
            .map((row) => {
              const iso = row.datetime.includes('T') ? row.datetime : row.datetime.replace(' ', 'T') + 'Z';
              const time = Math.floor(new Date(iso).getTime() / 1000);
              const open = Number(row.open);
              const high = Number(row.high);
              const low = Number(row.low);
              const close = Number(row.close);
              const volume = Number(row.volume || 100);
              if (!Number.isFinite(time) || !Number.isFinite(close)) return null;
              return { time, open, high, low, close, volume };
            })
            .filter((c): c is CandleDto => c !== null)
            .sort((a, b) => a.time - b.time);

          if (candles.length > 0) {
            res.json({
              configured: true,
              source: 'TWELVE_DATA',
              symbol,
              interval,
              candles,
            });
            return;
          }
        }
      } catch {
        // fall through to public Yahoo Forex live feed
      }
    }

    try {
      const { candles } = await fetchYahooForexCandles(symbol, interval, outputsize);
      res.json({
        configured: true,
        source: 'LIVE_FOREX',
        symbol,
        interval,
        candles,
      });
    } catch (err) {
      res.status(502).json({
        configured: false,
        source: 'ERROR',
        error: err instanceof Error ? err.message : 'Network error: Unable to fetch live Forex market feed.',
      });
    }
  });

  // Live Forex spot ticker endpoint
  app.get('/api/forex/ticker', async (req, res) => {
    const symbol = String(req.query.symbol || 'EUR/USD').trim();
    try {
      const { livePrice, candles } = await fetchYahooForexCandles(symbol, '1m', 5);
      const price = livePrice ?? candles[candles.length - 1]?.close;
      if (!price || !Number.isFinite(price)) {
        res.status(502).json({ error: 'Network error: Live Forex spot price unavailable.', source: 'ERROR' });
        return;
      }
      res.json({
        symbol,
        price,
        timeSec: Math.floor(Date.now() / 1000),
        source: 'LIVE_FOREX',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Network error: Live Forex ticker unreachable.',
        source: 'ERROR',
      });
    }
  });

  // Gemini API strictly writes a concise human-readable explanation of an already-computed deterministic signal
  app.post('/api/explain-signal', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini explanation unavailable: GEMINI_API_KEY is not set on the server.',
      });
      return;
    }

    const body = req.body ?? {};
    const {
      symbol,
      timeframe,
      direction,
      strength,
      categories,
      suggestedExpiry,
      structure,
      patterns,
      indicators,
      reasons,
      language,
    } = body;

    if (!symbol || !direction || typeof strength !== 'number') {
      res.status(400).json({ error: 'Missing required deterministic signal fields.' });
      return;
    }

    const targetLanguage = language === 'ur' ? 'Urdu (clear, natural trading Urdu in Urdu script)' : 'English';
    const categorySummary = Array.isArray(categories)
      ? categories.map((c: { label?: string; score?: number; weight?: number }) => `${c.label}: ${c.score}/${c.weight}`).join(', ')
      : '';
    const prompt = [
      'You are an objective quantitative market educator for Ahsan FX.',
      'Your ONLY job is to explain an ALREADY-COMPUTED technical indicator setup in plain human language.',
      'Do NOT invent prices, do NOT change the signal direction, NEVER claim guaranteed profit or 100% accuracy, and never describe Strength as a win probability (it measures indicator agreement).',
      `Write 2 to 3 concise sentences in ${targetLanguage}.`,
      '',
      `Pair: ${String(symbol)} | Timeframe: ${String(timeframe || '1m')}`,
      `Computed Signal: ${String(direction)} (Indicator Agreement Strength: ${strength}/100)`,
      categorySummary ? `Weighted Score Breakdown: ${categorySummary}` : '',
      `Suggested Expiry: ${String(suggestedExpiry || '2m')} | Market Structure: ${String(structure || 'RANGING')}`,
      `Detected Patterns: ${Array.isArray(patterns) && patterns.length > 0 ? patterns.join(', ') : 'None'}`,
      `Indicators: RSI=${indicators?.rsi ?? 'N/A'}, ADX=${indicators?.adx ?? 'N/A'}, MACD_Hist=${indicators?.macdHistogram ?? 'N/A'}, StochK=${indicators?.stochK ?? 'N/A'}`,
      `Reasons: ${Array.isArray(reasons) ? reasons.join(' | ') : ''}`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 220,
        },
      });
      const explanation = response.text?.trim();
      if (!explanation) {
        res.status(502).json({ error: 'Gemini returned an empty explanation.' });
        return;
      }
      res.json({ explanation });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate AI signal explanation.',
      });
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

async function bootstrap() {
  const app = createSignalAnalyzerApp();
  const server = http.createServer(app);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Market Signal Analyzer running on http://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(`${path.sep}server.ts`);

if (isDirectEntry) {
  bootstrap().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
