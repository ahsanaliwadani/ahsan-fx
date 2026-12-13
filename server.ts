import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { analyzeMarketSignal } from './src/engine/analyzer';
import { runStrategyBacktest } from './src/engine/backtester';
import { DEFAULT_INDICATOR_PARAMS, getPairById, RISK_PRESET_THRESHOLDS, TRADING_PAIRS } from './src/engine/constants';
import { aggregateCandles, extractLatestIndicators } from './src/engine/indicators';
import { deriveSubMinuteFrom1mCandles } from './src/services/demoFeed';
import type { RiskPreset, Timeframe } from './src/types/trading';

const ALLOWED_INTERVALS = new Set(['1m', '5m', '15m']);
const ALLOWED_CRYPTO_INTERVALS = new Set(['1s', '1m', '5m', '15m']);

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
const staleCache = new Map<string, CacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

async function cachedFetch<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  staleFallbackMs = 0
): Promise<T> {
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
      const savedNow = Date.now();
      responseCache.set(key, { value, expiresAt: savedNow + ttlMs });
      if (staleFallbackMs > 0) {
        staleCache.set(key, { value, expiresAt: savedNow + staleFallbackMs });
      }
      if (responseCache.size > 250) {
        const firstKey = responseCache.keys().next().value;
        if (firstKey) responseCache.delete(firstKey);
      }
      if (staleCache.size > 250) {
        const firstKey = staleCache.keys().next().value;
        if (firstKey) staleCache.delete(firstKey);
      }
      return value;
    })
    .catch((err) => {
      if (staleFallbackMs > 0) {
        const stale = staleCache.get(key) as CacheEntry<T> | undefined;
        if (stale && stale.expiresAt > Date.now()) {
          return stale.value;
        }
      }
      throw err;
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

  if (interval === '1s') {
    throw new Error(`Unable to load live 1s crypto candles (${errors.join(' | ') || 'upstream unreachable'})`);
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

let yahooBlockedUntilMs = 0;

export function setYahooBlockedForTest(durationMs: number): void {
  yahooBlockedUntilMs = durationMs > 0 ? Date.now() + durationMs : 0;
}

const BINANCE_FOREX_PROXY_SYMBOLS: Record<string, string> = {
  'EUR/USD': 'EURUSDT',
  'GBP/USD': 'GBPUSDT',
  'AUD/USD': 'AUDUSDT',
  EURUSD: 'EURUSDT',
  GBPUSD: 'GBPUSDT',
  AUDUSD: 'AUDUSDT',
};

function aggregateCandleDtos(candles: CandleDto[], targetTfSeconds: number): CandleDto[] {
  const buckets = new Map<number, CandleDto>();
  for (const c of candles) {
    const bucketTime = Math.floor(c.time / targetTfSeconds) * targetTfSeconds;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

function normalizeForexSlashSymbol(symbol: string): string {
  const clean = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  if (clean.length === 6) return `${clean.slice(0, 3)}/${clean.slice(3, 6)}`;
  return symbol.toUpperCase();
}

function scaleCandlesToLiveSpot(candles: CandleDto[], liveSpot: number | null): CandleDto[] {
  if (!liveSpot || !Number.isFinite(liveSpot) || liveSpot <= 0 || candles.length === 0) {
    return candles;
  }
  const lastClose = candles[candles.length - 1].close;
  if (!Number.isFinite(lastClose) || lastClose <= 0) return candles;

  const relDiff = Math.abs(liveSpot - lastClose) / lastClose;
  if (relDiff >= 0.08) {
    return candles;
  }

  // When a secondary FX venue sits >3 bps away from institutional ECN spot (e.g. Kraken USD/JPY),
  // ratio-scale the full series so history aligns cleanly without an artificial terminal jump.
  if (relDiff > 0.0003) {
    const scale = liveSpot / lastClose;
    const scaled = candles.map((c) => ({
      time: c.time,
      open: c.open * scale,
      high: c.high * scale,
      low: c.low * scale,
      close: c.close * scale,
      volume: c.volume,
    }));
    const last = scaled[scaled.length - 1];
    scaled[scaled.length - 1] = {
      ...last,
      high: Math.max(last.high, liveSpot),
      low: Math.min(last.low, liveSpot),
      close: liveSpot,
    };
    return scaled;
  }

  const out = [...candles];
  const last = out[out.length - 1];
  out[out.length - 1] = {
    ...last,
    high: Math.max(last.high, liveSpot),
    low: Math.min(last.low, liveSpot),
    close: liveSpot,
  };
  return out;
}

function prepopulateForexHigherTfCaches(symbol: string, outputsize: number, candles1m: CandleDto[]): void {
  if (candles1m.length < 90) return;
  const normSymbol = normalizeForexSlashSymbol(symbol);
  const now = Date.now();
  const sizesToStore = outputsize === 1000 ? [1000] : [outputsize, 1000];

  for (const [tfName, tfSec] of [
    ['5m', 300],
    ['15m', 900],
  ] as const) {
    const aggAll = aggregateCandleDtos(candles1m, tfSec);
    if (aggAll.length < 25) continue;
    for (const sz of sizesToStore) {
      const agg = aggAll.slice(-sz);
      const cacheVal = {
        configured: true,
        source: 'LIVE_FOREX',
        symbol: normSymbol,
        interval: tfName,
        candles: agg,
      };
      const cacheKey = `forex:candles:${normSymbol}:${tfName}:${sz}`;
      responseCache.set(cacheKey, { value: cacheVal, expiresAt: now + 60_000 });
      staleCache.set(cacheKey, { value: cacheVal, expiresAt: now + 900_000 });
    }
  }
}

async function fetchSwissquoteForexSpot(symbol: string): Promise<number | null> {
  const slash = normalizeForexSlashSymbol(symbol);
  if (!slash.includes('/')) return null;
  return cachedFetch(`forex:sq:${slash}`, 900, async () => {
    const [base, quote] = slash.split('/');
    const res = await fetchJsonWithTimeout(
      `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${encodeURIComponent(base)}/${encodeURIComponent(quote)}`,
      4000
    );
    if (!res.ok) throw new Error(`Swissquote HTTP ${res.status}`);
    const payload = (await res.json()) as Array<{
      spreadProfilePrices?: Array<{ bid?: number; ask?: number }>;
    }>;
    const q = payload?.[0]?.spreadProfilePrices?.[0];
    if (q && typeof q.bid === 'number' && typeof q.ask === 'number' && q.bid > 0 && q.ask > 0) {
      return (q.bid + q.ask) / 2;
    }
    throw new Error('Swissquote empty quote');
  }).catch(() => null);
}

async function fetchTradingViewForexMap(): Promise<Record<string, { close: number; open: number; high: number; low: number }>> {
  return cachedFetch('forex:tv:batch', 2000, async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch('https://scanner.tradingview.com/forex/scan', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          symbols: {
            tickers: ['FX:EURUSD', 'FX:GBPUSD', 'FX:USDJPY', 'FX:AUDUSD', 'FX:USDCAD', 'FX:EURJPY'],
          },
          columns: ['close', 'open', 'high', 'low'],
        }),
      });
      if (!res.ok) throw new Error(`TradingView HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ s?: string; d?: number[] }> };
      const out: Record<string, { close: number; open: number; high: number; low: number }> = {};
      for (const row of json.data ?? []) {
        if (!row.s || !Array.isArray(row.d) || typeof row.d[0] !== 'number') continue;
        const clean = row.s.replace(/^FX:/, '').toUpperCase();
        out[clean] = {
          close: row.d[0],
          open: row.d[1] ?? row.d[0],
          high: row.d[2] ?? row.d[0],
          low: row.d[3] ?? row.d[0],
        };
      }
      return out;
    } finally {
      clearTimeout(timer);
    }
  });
}

async function fetchLiveForexSpotWithFallbacks(symbol: string): Promise<number> {
  const clean = symbol.toUpperCase().replace(/[^A-Z]/g, '');

  // 1. Swissquote institutional ECN live BBO feed
  const sq = await fetchSwissquoteForexSpot(symbol);
  if (sq && Number.isFinite(sq) && sq > 0) return sq;

  // 2. TradingView live FX scanner batch feed
  try {
    const tvMap = await fetchTradingViewForexMap();
    const tv = tvMap[clean]?.close;
    if (tv && Number.isFinite(tv) && tv > 0) return tv;
  } catch {
    // continue
  }

  // 3. Kraken public FX ticker
  try {
    const res = await fetchJsonWithTimeout(`https://api.kraken.com/0/public/Ticker?pair=${encodeURIComponent(clean)}`, 4000);
    if (res.ok) {
      const j = (await res.json()) as { result?: Record<string, { c?: string[] }> };
      const entry = j.result ? Object.values(j.result)[0] : undefined;
      const price = Number(entry?.c?.[0]);
      if (Number.isFinite(price) && price > 0) return price;
    }
  } catch {
    // continue
  }

  // 4. Yahoo Finance (only when not in 429 cooldown)
  if (Date.now() >= yahooBlockedUntilMs) {
    try {
      const { livePrice, candles } = await fetchYahooForexCandles(symbol, '1m', 5);
      const price = livePrice ?? candles[candles.length - 1]?.close;
      if (price && Number.isFinite(price) && price > 0) return price;
    } catch {
      // continue
    }
  }

  // 5. OpenER FX rate last-resort live spot
  if (clean.length === 6) {
    const base = clean.slice(0, 3);
    const quote = clean.slice(3, 6);
    try {
      const res = await fetchJsonWithTimeout(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, 4500);
      if (res.ok) {
        const j = (await res.json()) as { rates?: Record<string, number> };
        const rate = j.rates?.[quote];
        if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) return rate;
      }
    } catch {
      // handled below
    }
  }

  throw new Error('Network error: Unable to reach live Forex spot feed.');
}

async function fetchKrakenForexCandles(
  symbol: string,
  interval: string,
  limit: number
): Promise<CandleDto[]> {
  const clean = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  const krakenInterval = interval === '15m' ? 15 : interval === '5m' ? 5 : 1;
  const res = await fetchJsonWithTimeout(
    `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(clean)}&interval=${krakenInterval}`,
    6500
  );
  if (!res.ok) throw new Error(`Kraken FX HTTP ${res.status}`);
  const payload = (await res.json()) as { error?: string[]; result?: Record<string, unknown> };
  if (Array.isArray(payload.error) && payload.error.length > 0 && !payload.result) {
    throw new Error(payload.error[0]);
  }
  if (!payload.result) throw new Error(payload.error?.[0] || 'Empty Kraken FX payload');
  const rows = Object.entries(payload.result).find(([k]) => k !== 'last')?.[1];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Empty Kraken FX candles');
  }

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
  if (candles.length === 0) throw new Error('Invalid Kraken FX candles');

  const liveSpot = await fetchLiveForexSpotWithFallbacks(symbol).catch(() => null);
  return scaleCandlesToLiveSpot(candles.slice(-limit), liveSpot);
}

async function fetchBinanceForexProxyCandles(
  symbol: string,
  interval: string,
  limit: number
): Promise<CandleDto[]> {
  const norm = normalizeForexSlashSymbol(symbol);
  const proxySymbol = BINANCE_FOREX_PROXY_SYMBOLS[norm] || BINANCE_FOREX_PROXY_SYMBOLS[norm.replace(/[^A-Z]/g, '')];
  if (!proxySymbol) {
    throw new Error(`No FX proxy feed for ${symbol}`);
  }
  const { candles } = await fetchCryptoCandlesWithFallbacks(proxySymbol, interval, limit);
  const liveSpot = await fetchLiveForexSpotWithFallbacks(symbol).catch(() => null);
  return scaleCandlesToLiveSpot(candles.slice(-limit), liveSpot);
}

async function fetchYahooForexCandles(
  symbol: string,
  interval: string,
  limit: number
): Promise<{ candles: CandleDto[]; rawCandles: CandleDto[]; livePrice: number | null }> {
  if (Date.now() < yahooBlockedUntilMs) {
    throw new Error('Yahoo Forex cooldown active');
  }

  const yahooTicker =
    YAHOO_FOREX_SYMBOLS[symbol] ||
    YAHOO_FOREX_SYMBOLS[symbol.replace(/[^A-Z]/g, '')] ||
    `${symbol.replace(/[^A-Z]/g, '')}=X`;
  const range = interval === '1m' ? '5d' : '1mo';
  const host = Math.random() < 0.5 ? 'query1.finance.yahoo.com' : 'query2.finance.yahoo.com';
  const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooTicker)}?interval=${encodeURIComponent(interval)}&range=${range}&includePrePost=true`;

  const upstream = await fetchJsonWithTimeout(url, 6500);
  if (upstream.status === 429 || upstream.status === 403) {
    // Trip circuit breaker for 5 minutes so cloud IPs bypass Yahoo immediately and use Kraken/Swissquote
    yahooBlockedUntilMs = Date.now() + 300_000;
    throw new Error(`Forex feed HTTP ${upstream.status}`);
  }
  if (!upstream.ok) {
    throw new Error(`Forex feed HTTP ${upstream.status}`);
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
    throw new Error(payload.chart?.error?.description || 'Empty live Forex data');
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
  if (candles.length === 0) {
    throw new Error('Empty live Forex candles');
  }

  return {
    candles: candles.slice(-limit),
    rawCandles: candles,
    livePrice:
      typeof result.meta?.regularMarketPrice === 'number' && Number.isFinite(result.meta.regularMarketPrice)
        ? result.meta.regularMarketPrice
        : candles[candles.length - 1].close,
  };
}

async function fetchForexCandlesWithFallbacks(
  symbol: string,
  interval: string,
  limit: number
): Promise<{ candles: CandleDto[]; source: string }> {
  const normSymbol = normalizeForexSlashSymbol(symbol);
  const errors: string[] = [];

  // For 5m/15m, check if fresh 1m candles exist in memory first so we avoid extra upstream hits
  if (interval === '5m' || interval === '15m') {
    const tfSec = interval === '15m' ? 900 : 300;
    const cached1m = responseCache.get(`forex:candles:${normSymbol}:1m:1000`) as
      | CacheEntry<{ candles?: CandleDto[] }>
      | undefined;
    if (cached1m && cached1m.expiresAt > Date.now() && Array.isArray(cached1m.value.candles) && cached1m.value.candles.length >= 90) {
      const agg = aggregateCandleDtos(cached1m.value.candles, tfSec).slice(-limit);
      if (agg.length >= 25) {
        return { candles: agg, source: 'LIVE_FOREX' };
      }
    }
  }

  try {
    const { candles, rawCandles } = await fetchYahooForexCandles(normSymbol, interval, limit);
    if (interval === '1m') {
      prepopulateForexHigherTfCaches(normSymbol, limit, rawCandles);
    }
    return { candles, source: 'LIVE_FOREX' };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Yahoo Forex error');
  }

  try {
    const candles = await fetchKrakenForexCandles(normSymbol, interval, limit);
    if (interval === '1m') {
      prepopulateForexHigherTfCaches(normSymbol, limit, candles);
    }
    return { candles, source: 'LIVE_FOREX' };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Kraken Forex error');
  }

  try {
    const candles = await fetchBinanceForexProxyCandles(normSymbol, interval, limit);
    if (interval === '1m') {
      prepopulateForexHigherTfCaches(normSymbol, limit, candles);
    }
    return { candles, source: 'LIVE_FOREX' };
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'FX Proxy error');
  }

  if (interval === '5m' || interval === '15m') {
    const tfSec = interval === '15m' ? 900 : 300;
    const cached1m =
      (responseCache.get(`forex:candles:${normSymbol}:1m:1000`) as CacheEntry<{ candles?: CandleDto[] }> | undefined) ??
      (staleCache.get(`forex:candles:${normSymbol}:1m:1000`) as CacheEntry<{ candles?: CandleDto[] }> | undefined);
    if (cached1m?.value?.candles && cached1m.value.candles.length >= 40) {
      const agg = aggregateCandleDtos(cached1m.value.candles, tfSec).slice(-limit);
      if (agg.length > 0) {
        return { candles: agg, source: 'LIVE_FOREX' };
      }
    }
  }

  throw new Error(errors[errors.length - 1] || 'Network error: Unable to reach live Forex feed.');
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

    if (!ALLOWED_CRYPTO_INTERVALS.has(interval)) {
      res.status(400).json({ error: 'Invalid interval. Allowed: 1s, 1m, 5m, 15m' });
      return;
    }

    const ttlMs = interval === '1s' ? 1500 : interval === '1m' ? 8000 : 25000;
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

  // Server-side proxy for real live Forex candles (TwelveData if env key set -> Yahoo -> Kraken FX -> Binance FX Proxy)
  app.get('/api/forex/candles', async (req, res) => {
    const rawSymbol = String(req.query.symbol || 'EUR/USD').trim();
    const symbol = normalizeForexSlashSymbol(rawSymbol);
    const interval = String(req.query.interval || '1m');
    const outputsize = Math.min(1000, Math.max(50, Number(req.query.outputsize) || 1000));

    if (!ALLOWED_INTERVALS.has(interval)) {
      res.status(400).json({ error: 'Invalid interval. Allowed: 1m, 5m, 15m' });
      return;
    }

    const ttlMs = interval === '1m' ? 20000 : 60000;
    try {
      const payload = await cachedFetch(
        `forex:candles:${symbol}:${interval}:${outputsize}`,
        ttlMs,
        async () => {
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
                  tdPayload.values.map((row) => {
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
              // fall through to live Forex multi-provider chain
            }
          }

          const { candles, source } = await fetchForexCandlesWithFallbacks(symbol, interval, outputsize);
          return {
            configured: true,
            source,
            symbol,
            interval,
            candles,
          };
        },
        900_000
      );

      res.json(payload);
    } catch (err) {
      res.status(502).json({
        configured: false,
        source: 'ERROR',
        error: err instanceof Error ? err.message : 'Network error: Unable to fetch live Forex market feed.',
      });
    }
  });

  // Live Forex spot ticker endpoint (Swissquote ECN -> TradingView -> Kraken -> Yahoo -> OpenER)
  app.get('/api/forex/ticker', async (req, res) => {
    const symbol = normalizeForexSlashSymbol(String(req.query.symbol || 'EUR/USD').trim());
    try {
      const payload = await cachedFetch(
        `forex:ticker:${symbol}`,
        450,
        async () => {
          const price = await fetchLiveForexSpotWithFallbacks(symbol);
          return {
            symbol,
            price,
            timeSec: Math.floor(Date.now() / 1000),
            source: 'LIVE_FOREX',
          };
        },
        60_000
      );
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Network error: Live Forex ticker unreachable.',
        source: 'ERROR',
      });
    }
  });

  // Backend multi-pair live market analytics snapshot (MTF engine + CHOP + Supertrend + rolling backtest edge)
  app.get('/api/analytics/market-snapshot', async (_req, res) => {
    try {
      const snapshot = await cachedFetch('analytics:market-snapshot:v3', 15000, async () => {
        const items: Array<{
          pairId: string;
          symbol: string;
          assetClass: 'CRYPTO' | 'FOREX';
          price: number;
          change15mPct: number;
          atrPct: number;
          adx: number;
          rsi: number;
          choppiness: number;
          supertrendDir: 'UP' | 'DOWN';
          efficiencyRatio: number;
          regime: 'STRONG_TREND' | 'TRENDING' | 'MIXED' | 'CHOPPY';
          direction: string;
          bestDirection: 'UP' | 'DOWN';
          strength: number;
          qualityGrade: 'A+' | 'A' | 'B' | 'C';
          convictionMargin: number;
          sessionTag: string;
          structure: string;
          breakoutQuality: string;
          falseBreakoutFiltered: boolean;
          suggestedExpiry: string;
          backtestWinRate: number | null;
          backtestProfitFactor: number | null;
          backtestTrades: number;
          recommendedBacktest: boolean;
        }> = [];

        // Fetch in gentle batches of 3 reusing primary 1m caches so zero upstream spikes occur
        for (let i = 0; i < TRADING_PAIRS.length; i += 3) {
          const batch = TRADING_PAIRS.slice(i, i + 3);
          const settled = await Promise.allSettled(
            batch.map(async (pair) => {
              const candles1m =
                pair.assetClass === 'CRYPTO' && pair.binanceSymbol
                  ? (
                      await cachedFetch(`crypto:candles:${pair.binanceSymbol}:1m:1000`, 8000, () =>
                        fetchCryptoCandlesWithFallbacks(pair.binanceSymbol!, '1m', 1000)
                      )
                    ).candles
                  : (
                      await cachedFetch(
                        `forex:candles:${normalizeForexSlashSymbol(pair.twelveDataSymbol || pair.symbol)}:1m:1000`,
                        20000,
                        () => fetchForexCandlesWithFallbacks(pair.twelveDataSymbol || pair.symbol, '1m', 1000),
                        900_000
                      )
                    ).candles;

              const candles5m = aggregateCandles(candles1m, 300);
              const candles15m = aggregateCandles(candles1m, 900);
              const sig = analyzeMarketSignal({
                pair,
                timeframe: '1m',
                mtfCandles: {
                  '1m': candles1m.slice(-280),
                  '5m': candles5m.slice(-280),
                  '15m': candles15m.slice(-280),
                },
                riskLevel: 'MODERATE',
                params: DEFAULT_INDICATOR_PARAMS,
              });
              const latest = extractLatestIndicators(candles1m.slice(-240), DEFAULT_INDICATOR_PARAMS);
              const bt = runStrategyBacktest({
                pair,
                timeframe: '1m',
                candles: candles1m.slice(-240),
                riskLevel: 'MODERATE',
                params: DEFAULT_INDICATOR_PARAMS,
                stepBars: 4,
              });

              const tail = candles1m.slice(-15);
              const first = tail[0]?.close ?? 0;
              const last = tail[tail.length - 1]?.close ?? sig.entryPrice;
              const change15mPct = first > 0 ? Number((((last - first) / first) * 100).toFixed(3)) : 0;
              const er = sig.efficiencyRatio ?? latest.efficiencyRatio ?? 0;
              const atrPct = last > 0 && latest.atr ? Number(((latest.atr / last) * 100).toFixed(4)) : 0;
              const adxVal = Number((latest.adx ?? 0).toFixed(1));
              const chopVal = Number((latest.choppiness ?? 50).toFixed(1));
              const regime =
                sig.marketRegime ??
                (er >= 0.35 && adxVal >= 22 ? 'TRENDING' : er >= 0.22 ? 'MIXED' : 'CHOPPY');

              return {
                pairId: pair.id,
                symbol: pair.symbol,
                assetClass: pair.assetClass,
                price: Number(last.toFixed(pair.digits)),
                change15mPct,
                atrPct,
                adx: adxVal,
                rsi: Number((latest.rsi ?? 50).toFixed(1)),
                choppiness: chopVal,
                supertrendDir: (latest.supertrendDir ?? sig.bestDirection) as 'UP' | 'DOWN',
                efficiencyRatio: Number(er.toFixed(3)),
                regime,
                direction: sig.direction,
                bestDirection: sig.bestDirection,
                strength: sig.strength,
                qualityGrade: sig.qualityGrade ?? 'C',
                convictionMargin: sig.convictionMargin ?? 0,
                sessionTag: sig.sessionTag ?? 'ASIAN',
                structure: sig.structure,
                breakoutQuality: sig.breakoutQuality ?? 'NONE',
                falseBreakoutFiltered: Boolean(sig.falseBreakoutFiltered),
                suggestedExpiry: sig.suggestedExpiry,
                backtestWinRate: bt.totalTrades > 0 ? bt.winRate : null,
                backtestProfitFactor: bt.totalTrades > 0 ? bt.profitFactor : null,
                backtestTrades: bt.totalTrades,
                recommendedBacktest: bt.recommended,
              };
            })
          );

          for (const resItem of settled) {
            if (resItem.status === 'fulfilled') {
              items.push(resItem.value);
            }
          }
        }

        const scoreItem = (p: (typeof items)[number]) =>
          p.strength +
          (p.direction !== 'NO TRADE' ? 12 : 0) +
          (p.qualityGrade === 'A+' ? 8 : p.qualityGrade === 'A' ? 5 : 0) +
          (p.regime === 'STRONG_TREND' ? 6 : p.regime === 'TRENDING' ? 3 : p.regime === 'CHOPPY' ? -6 : 0) +
          (p.breakoutQuality === 'CONFIRMED' ? 6 : 0) -
          (p.falseBreakoutFiltered ? 14 : 0) +
          (p.backtestWinRate !== null ? (p.backtestWinRate - 54.1) * 0.45 : 0);

        const sorted = items.sort((a, b) => scoreItem(b) - scoreItem(a));
        const total = Math.max(1, sorted.length);
        const bullishCount = sorted.filter((p) => p.bestDirection === 'UP').length;
        const bearishCount = sorted.filter((p) => p.bestDirection === 'DOWN').length;
        const avgAdx = Number((sorted.reduce((acc, p) => acc + p.adx, 0) / total).toFixed(1));
        const avgChoppiness = Number((sorted.reduce((acc, p) => acc + p.choppiness, 0) / total).toFixed(1));
        const utcHour = new Date().getUTCHours();
        const sessionLiquidity =
          utcHour >= 12 && utcHour < 16
            ? 'LDN_NY_OVERLAP'
            : utcHour >= 7 && utcHour < 12
              ? 'LONDON'
              : utcHour >= 16 && utcHour < 21
                ? 'NEW_YORK'
                : 'ASIAN';

        return {
          pairs: sorted,
          summary: {
            totalTracked: sorted.length,
            activeSignals: sorted.filter((p) => p.direction !== 'NO TRADE').length,
            highGradeSetups: sorted.filter((p) => p.qualityGrade === 'A+' || p.qualityGrade === 'A').length,
            strongTrendPairs: sorted.filter((p) => p.regime === 'STRONG_TREND').length,
            trendingPairs: sorted.filter((p) => p.regime === 'TRENDING' || p.regime === 'STRONG_TREND').length,
            choppyPairs: sorted.filter((p) => p.regime === 'CHOPPY').length,
            avgAdx,
            avgChoppiness,
            bullishPct: Math.round((bullishCount / total) * 100),
            bearishPct: Math.round((bearishCount / total) * 100),
            sessionLiquidity,
            topPick: sorted[0] ?? null,
          },
        };
      });

      res.json({ ok: true, brand: 'Ahsan FX', ...snapshot, timestamp: Date.now() });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to compute market analytics snapshot.',
      });
    }
  });

  // Server-side deterministic multi-timeframe signal evaluation + rolling backtest health for any tracked pair
  app.get('/api/analytics/signal', async (req, res) => {
    const rawPair = String(req.query.pairId || req.query.symbol || 'BTCUSDT')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const pair = getPairById(rawPair);
    const reqTf = String(req.query.timeframe || '1m') as Timeframe;
    const timeframe: Timeframe = ['5s', '30s', '1m', '5m', '15m'].includes(reqTf) ? reqTf : '1m';
    const rawRisk = String(req.query.risk || 'MODERATE').toUpperCase() as RiskPreset;
    const riskLevel: RiskPreset = rawRisk in RISK_PRESET_THRESHOLDS ? rawRisk : 'MODERATE';

    try {
      const candles1m =
        pair.assetClass === 'CRYPTO' && pair.binanceSymbol
          ? (
              await cachedFetch(`crypto:candles:${pair.binanceSymbol}:1m:1000`, 8000, () =>
                fetchCryptoCandlesWithFallbacks(pair.binanceSymbol!, '1m', 1000)
              )
            ).candles
          : (
              await cachedFetch(
                `forex:candles:${normalizeForexSlashSymbol(pair.twelveDataSymbol || pair.symbol)}:1m:1000`,
                20000,
                () => fetchForexCandlesWithFallbacks(pair.twelveDataSymbol || pair.symbol, '1m', 1000),
                900_000
              )
            ).candles;

      const candles5m = aggregateCandles(candles1m, 300);
      const candles15m = aggregateCandles(candles1m, 900);
      let candles30s: ReturnType<typeof aggregateCandles> = [];
      let candles5s: ReturnType<typeof aggregateCandles> = [];
      if (timeframe === '5s' || timeframe === '30s') {
        if (pair.assetClass === 'CRYPTO' && pair.binanceSymbol) {
          try {
            const c1s = (
              await cachedFetch(`crypto:candles:${pair.binanceSymbol}:1s:1000`, 1500, () =>
                fetchCryptoCandlesWithFallbacks(pair.binanceSymbol!, '1s', 1000)
              )
            ).candles;
            const real5s = aggregateCandles(c1s, 5);
            const real30s = aggregateCandles(c1s, 30);
            candles5s = real5s.length >= 60 ? real5s : deriveSubMinuteFrom1mCandles(candles1m, 5, pair, 600);
            const derived30s = deriveSubMinuteFrom1mCandles(candles1m, 30, pair, 400);
            const cutoff30 = real30s[0]?.time ?? Infinity;
            candles30s = real30s.length > 0 ? [...derived30s.filter((b) => b.time < cutoff30), ...real30s].slice(-400) : derived30s;
          } catch {
            candles30s = deriveSubMinuteFrom1mCandles(candles1m, 30, pair, 400);
            candles5s = timeframe === '5s' ? deriveSubMinuteFrom1mCandles(candles1m, 5, pair, 600) : [];
          }
        } else {
          candles30s = deriveSubMinuteFrom1mCandles(candles1m, 30, pair, 400);
          candles5s = timeframe === '5s' ? deriveSubMinuteFrom1mCandles(candles1m, 5, pair, 600) : [];
        }
      }

      const signal = analyzeMarketSignal({
        pair,
        timeframe,
        mtfCandles: {
          '5s': candles5s.length ? candles5s : undefined,
          '30s': candles30s.length ? candles30s : undefined,
          '1m': candles1m.slice(-280),
          '5m': candles5m.slice(-280),
          '15m': candles15m.slice(-280),
        },
        riskLevel,
        params: DEFAULT_INDICATOR_PARAMS,
      });

      const btCandles =
        timeframe === '5s'
          ? candles5s
          : timeframe === '30s'
            ? candles30s
            : timeframe === '5m'
              ? candles5m
              : timeframe === '15m'
                ? candles15m
                : candles1m.slice(-300);

      const bt = runStrategyBacktest({
        pair,
        timeframe,
        candles: btCandles,
        riskLevel,
        params: DEFAULT_INDICATOR_PARAMS,
        stepBars: timeframe === '5s' ? 8 : 3,
      });

      res.json({
        ok: true,
        brand: 'Ahsan FX',
        signal,
        backtestHealth: {
          winRate: bt.totalTrades > 0 ? bt.winRate : null,
          profitFactor: bt.totalTrades > 0 ? bt.profitFactor : null,
          totalTrades: bt.totalTrades,
          breakEvenWinRate: bt.breakEvenWinRate,
          recommended: bt.recommended,
        },
        timestamp: Date.now(),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to evaluate live pair signal.',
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
