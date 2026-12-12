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

const KRAKEN_CRYPTO_SYMBOLS: Record<string, string> = {
  BTCUSDT: 'XBTUSD',
  ETHUSDT: 'ETHUSD',
  SOLUSDT: 'SOLUSD',
  BNBUSDT: 'BNBUSD',
  XRPUSDT: 'XRPUSD',
};

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const responseCache = new Map<string, CacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

async function cachedFetch<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const cached = responseCache.get(key) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const inflight = inflightRequests.get(key) as Promise<T> | undefined;
  if (inflight) {
    return inflight;
  }

  const promise = loader()
    .then((value) => {
      responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      if (responseCache.size > 200) {
        const firstKey = responseCache.keys().next().value;
        if (firstKey) responseCache.delete(firstKey);
      }
      return value;
    })
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, promise);
  return promise;
}

function normalizeCandles(raw: CandleDto[]): CandleDto[] {
  const byTime = new Map<number, CandleDto>();
  for (const c of raw) {
    if (
      !c ||
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close) ||
      c.close <= 0 ||
      c.open <= 0
    ) {
      continue;
    }
    const time = Math.floor(c.time);
    const bodyHigh = Math.max(c.open, c.close);
    const bodyLow = Math.min(c.open, c.close);
    // Clamp corrupted upstream single-bar spike wicks (>12% away from candle body)
    const rawHigh = Math.max(bodyHigh, c.high);
    const rawLow = Math.min(bodyLow, c.low);
    const high = rawHigh > bodyHigh * 1.12 ? bodyHigh * 1.02 : rawHigh;
    const low = rawLow < bodyLow * 0.88 ? bodyLow * 0.98 : rawLow;
    byTime.set(time, {
      time,
      open: c.open,
      high,
      low,
      close: c.close,
      volume: Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 100,
    });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

async function fetchCryptoCandlesWithFallbacks(
  symbol: string,
  interval: string,
  limit: number
): Promise<{ candles: CandleDto[]; source: string }> {
  const errors: string[] = [];

  // 1. Binance Spot + Vision endpoints
  const binanceEndpoints = [
    `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
    `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`,
  ];
  for (const endpoint of binanceEndpoints) {
    try {
      const upstream = await fetchJsonWithTimeout(endpoint, 6500);
      if (!upstream.ok) {
        errors.push(`Binance HTTP ${upstream.status}`);
        continue;
      }
      const raw = (await upstream.json()) as unknown[];
      if (!Array.isArray(raw) || raw.length === 0) {
        errors.push('Empty Binance payload');
        continue;
      }
      const candles = normalizeCandles(
        raw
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
          .filter((c): c is CandleDto => Boolean(c))
      );

      if (candles.length > 0) {
        return { candles: candles.slice(-limit), source: 'BINANCE_REST' };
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
    const upstream = await fetchJsonWithTimeout(okxUrl, 6500);
    if (upstream.ok) {
      const payload = (await upstream.json()) as { data?: string[][] };
      if (Array.isArray(payload.data) && payload.data.length > 0) {
        const candles = normalizeCandles(
          payload.data.map((row) => ({
            time: Math.floor(Number(row[0]) / 1000),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5] || 0),
          }))
        );
        if (candles.length > 0) {
          return { candles: candles.slice(-limit), source: 'BINANCE_REST' };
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
    const upstream = await fetchJsonWithTimeout(bybitUrl, 6500);
    if (upstream.ok) {
      const payload = (await upstream.json()) as { result?: { list?: string[][] } };
      const list = payload.result?.list;
      if (Array.isArray(list) && list.length > 0) {
        const candles = normalizeCandles(
          list.map((row) => ({
            time: Math.floor(Number(row[0]) / 1000),
            open: Number(row[1]),
            high: Number(row[2]),
            low: Number(row[3]),
            close: Number(row[4]),
            volume: Number(row[5] || 0),
          }))
        );
        if (candles.length > 0) {
          return { candles: candles.slice(-limit), source: 'BINANCE_REST' };
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Bybit network error');
  }

  // 4. Kraken Public OHLC fallback
  const krakenPair = KRAKEN_CRYPTO_SYMBOLS[symbol];
  if (krakenPair) {
    const krakenInterval = interval === '15m' ? 15 : interval === '5m' ? 5 : 1;
    try {
      const krakenUrl = `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(krakenPair)}&interval=${krakenInterval}`;
      const upstream = await fetchJsonWithTimeout(krakenUrl, 6500);
      if (upstream.ok) {
        const payload = (await upstream.json()) as { result?: Record<string, unknown> };
        const resultObj = payload.result;
        if (resultObj) {
          const rows = Object.entries(resultObj).find(([k]) => k !== 'last')?.[1];
          if (Array.isArray(rows) && rows.length > 0) {
            const candles = normalizeCandles(
              (rows as Array<Array<string | number>>).map((row) => ({
                time: Math.floor(Number(row[0])),
                open: Number(row[1]),
                high: Number(row[2]),
                low: Number(row[3]),
                close: Number(row[4]),
                volume: Number(row[6] || 100),
              }))
            );
            if (candles.length > 0) {
              return { candles: candles.slice(-limit), source: 'BINANCE_REST' };
            }
          }
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Kraken network error');
    }
  }

  throw new Error(errors[0] || 'Network error: Unable to reach live crypto market feeds.');
}

async function fetchYahooForexCandles(
  symbol: string,
  interval: string,
  limit: number
): Promise<{ candles: CandleDto[]; livePrice: number | null }> {
  const yahooTicker =
    YAHOO_FOREX_SYMBOLS[symbol] ||
    YAHOO_FOREX_SYMBOLS[symbol.replace(/[^A-Z]/g, '')] ||
    `${symbol.replace(/[^A-Z]/g, '')}=X`;
  const ranges = interval === '1m' ? ['5d', '1d'] : ['1mo', '5d'];
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastError = 'Network error: Unable to reach live Forex feed.';

  for (const range of ranges) {
    for (const host of hosts) {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooTicker)}?interval=${encodeURIComponent(interval)}&range=${range}&includePrePost=true`;
      try {
        const upstream = await fetchJsonWithTimeout(url, 7500);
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

        const rawCandles: CandleDto[] = [];
        for (let i = 0; i < timestamps.length; i++) {
          const close = closes[i];
          if (close === null || close === undefined || !Number.isFinite(close) || close <= 0) continue;
          const open = opens[i] ?? close;
          const high = highs[i] ?? Math.max(open, close);
          const low = lows[i] ?? Math.min(open, close);
          const volume = vols[i] ?? 100;
          rawCandles.push({
            time: timestamps[i],
            open: Number(open),
            high: Number(high),
            low: Number(low),
            close: Number(close),
            volume: Number(volume) || 100,
          });
        }

        const candles = normalizeCandles(rawCandles);
        if (candles.length > 0) {
          return {
            candles: candles.slice(-limit),
            livePrice:
              typeof result.meta?.regularMarketPrice === 'number' && Number.isFinite(result.meta.regularMarketPrice)
                ? result.meta.regularMarketPrice
                : candles[candles.length - 1].close,
          };
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error reaching Forex feed';
      }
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
      brand: 'Ahsan FX',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: Date.now(),
    });
  });

  // Server-side proxy for live Crypto klines (Binance -> Binance Vision -> OKX -> Bybit -> Kraken)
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

    const ttlMs = interval === '1m' ? 8000 : 25000;
    try {
      const { candles, source } = await cachedFetch(`crypto:candles:${symbol}:${interval}:${limit}`, ttlMs, () =>
        fetchCryptoCandlesWithFallbacks(symbol, interval, limit)
      );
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

  // Fast live crypto spot ticker proxy (Binance -> Binance Vision -> OKX -> Bybit)
  app.get('/api/crypto/ticker', async (req, res) => {
    const symbol = String(req.query.symbol || 'BTCUSDT')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    try {
      const payload = await cachedFetch(`crypto:ticker:${symbol}`, 900, async () => {
        const urls = [
          `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`,
          `https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(symbol)}`,
        ];

        for (const url of urls) {
          try {
            const upstream = await fetchJsonWithTimeout(url, 3500);
            if (upstream.ok) {
              const data = (await upstream.json()) as { price?: string };
              const price = Number(data.price);
              if (Number.isFinite(price) && price > 0) {
                return { symbol, price, timeSec: Math.floor(Date.now() / 1000), source: 'BINANCE_REST' };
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
            3500
          );
          if (upstream.ok) {
            const data = (await upstream.json()) as { data?: Array<{ last?: string }> };
            const price = Number(data.data?.[0]?.last);
            if (Number.isFinite(price) && price > 0) {
              return { symbol, price, timeSec: Math.floor(Date.now() / 1000), source: 'BINANCE_REST' };
            }
          }
        } catch {
          // try bybit
        }

        try {
          const upstream = await fetchJsonWithTimeout(
            `https://api.bybit.com/v5/market/tickers?category=spot&symbol=${encodeURIComponent(symbol)}`,
            3500
          );
          if (upstream.ok) {
            const data = (await upstream.json()) as { result?: { list?: Array<{ lastPrice?: string }> } };
            const price = Number(data.result?.list?.[0]?.lastPrice);
            if (Number.isFinite(price) && price > 0) {
              return { symbol, price, timeSec: Math.floor(Date.now() / 1000), source: 'BINANCE_REST' };
            }
          }
        } catch {
          // handled below
        }

        throw new Error('Network error: Unable to reach live crypto ticker feed.');
      });

      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Network error: Unable to reach live crypto ticker feed.',
        source: 'ERROR',
      });
    }
  });

  // Server-side proxy for real live Forex candles (TwelveData if env key set -> Yahoo Finance)
  app.get('/api/forex/candles', async (req, res) => {
    const symbol = String(req.query.symbol || 'EUR/USD').trim();
    const interval = String(req.query.interval || '1m');
    const outputsize = Math.min(1000, Math.max(50, Number(req.query.outputsize) || 1000));

    if (!ALLOWED_INTERVALS.has(interval)) {
      res.status(400).json({ error: 'Invalid interval. Allowed: 1m, 5m, 15m' });
      return;
    }

    const ttlMs = interval === '1m' ? 10000 : 30000;
    try {
      const payload = await cachedFetch(`forex:candles:${symbol}:${interval}:${outputsize}`, ttlMs, async () => {
        const envKey = process.env.TWELVE_DATA_API_KEY?.trim() || '';
        if (envKey) {
          const tdInterval = mapTwelveDataInterval(interval);
          const tdUrl = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
            symbol
          )}&interval=${tdInterval}&outputsize=${outputsize}&timezone=UTC&apikey=${encodeURIComponent(envKey)}`;

          try {
            const upstream = await fetchJsonWithTimeout(tdUrl, 6500);
            const tdPayload = (await upstream.json()) as {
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
            if (upstream.ok && tdPayload.status !== 'error' && Array.isArray(tdPayload.values) && tdPayload.values.length > 0) {
              const candles = normalizeCandles(
                tdPayload.values
                  .map((row) => {
                    const iso = row.datetime.includes('T') ? row.datetime : row.datetime.replace(' ', 'T') + 'Z';
                    const time = Math.floor(new Date(iso).getTime() / 1000);
                    return {
                      time,
                      open: Number(row.open),
                      high: Number(row.high),
                      low: Number(row.low),
                      close: Number(row.close),
                      volume: Number(row.volume || 100),
                    };
                  })
              );

              if (candles.length > 0) {
                return {
                  configured: true,
                  source: 'TWELVE_DATA',
                  symbol,
                  interval,
                  candles,
                };
              }
            }
          } catch {
            // fall through to public Yahoo Forex live feed
          }
        }

        const { candles } = await fetchYahooForexCandles(symbol, interval, outputsize);
        return {
          configured: true,
          source: 'LIVE_FOREX',
          symbol,
          interval,
          candles,
        };
      });

      res.json(payload);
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
      const payload = await cachedFetch(`forex:ticker:${symbol}`, 1200, async () => {
        const { livePrice, candles } = await fetchYahooForexCandles(symbol, '1m', 5);
        const price = livePrice ?? candles[candles.length - 1]?.close;
        if (!price || !Number.isFinite(price)) {
          throw new Error('Network error: Live Forex spot price unavailable.');
        }
        return {
          symbol,
          price,
          timeSec: Math.floor(Date.now() / 1000),
          source: 'LIVE_FOREX',
        };
      });
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Network error: Live Forex ticker unreachable.',
        source: 'ERROR',
      });
    }
  });

  // Backend multi-pair live market analytics snapshot (trend slope, ATR volatility %, efficiency ratio)
  app.get('/api/analytics/market-snapshot', async (_req, res) => {
    try {
      const snapshot = await cachedFetch('analytics:market-snapshot', 12000, async () => {
        const targets = [
          { pairId: 'BTCUSDT', type: 'CRYPTO' as const, symbol: 'BTCUSDT' },
          { pairId: 'ETHUSDT', type: 'CRYPTO' as const, symbol: 'ETHUSDT' },
          { pairId: 'EURUSD', type: 'FOREX' as const, symbol: 'EUR/USD' },
          { pairId: 'GBPUSD', type: 'FOREX' as const, symbol: 'GBP/USD' },
        ];

        const results = await Promise.allSettled(
          targets.map(async (item) => {
            const candles =
              item.type === 'CRYPTO'
                ? (await fetchCryptoCandlesWithFallbacks(item.symbol, '1m', 30)).candles
                : (await fetchYahooForexCandles(item.symbol, '1m', 30)).candles;
            const tail = candles.slice(-15);
            const first = tail[0]?.close ?? 0;
            const last = tail[tail.length - 1]?.close ?? 0;
            const netMove = Math.abs(last - first);
            let path = 0;
            for (let i = 1; i < tail.length; i++) {
              path += Math.abs(tail[i].close - tail[i - 1].close);
            }
            const efficiencyRatio = path > 0 ? Number((netMove / path).toFixed(3)) : 0;
            const changePct = first > 0 ? Number((((last - first) / first) * 100).toFixed(3)) : 0;
            return {
              pairId: item.pairId,
              symbol: item.symbol,
              price: last,
              change15mPct: changePct,
              efficiencyRatio,
              regime: efficiencyRatio >= 0.35 ? 'TRENDING' : efficiencyRatio >= 0.22 ? 'MIXED' : 'CHOPPY',
            };
          })
        );

        return results
          .filter((r) => r.status === 'fulfilled')
          .map((r) => (r as PromiseFulfilledResult<{
            pairId: string;
            symbol: string;
            price: number;
            change15mPct: number;
            efficiencyRatio: number;
            regime: string;
          }>).value);
      });

      res.json({ ok: true, brand: 'Ahsan FX', pairs: snapshot, timestamp: Date.now() });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to compute market analytics snapshot.',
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
    } = body;

    if (!symbol || !direction || typeof strength !== 'number') {
      res.status(400).json({ error: 'Missing required deterministic signal fields.' });
      return;
    }

    const targetLanguage = 'English';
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
    console.log(`Ahsan FX running on http://0.0.0.0:${port}`);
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
