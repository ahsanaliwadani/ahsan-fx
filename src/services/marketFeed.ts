import { Candle, FeedSource, PairDefinition, Timeframe } from '../types/trading';
import { TRADING_PAIRS } from '../engine/constants';
import { deriveSubMinuteFrom1mCandles } from './demoFeed';

export interface PairFeedResponse {
  candles: Candle[];
  source: FeedSource;
  error?: string;
}

export async function fetchCandlesForPair(options: {
  pair: PairDefinition;
  timeframe: Timeframe;
  limit?: number;
}): Promise<PairFeedResponse> {
  const { pair, timeframe, limit = 1000 } = options;

  const upstreamTf: '1m' | '5m' | '15m' =
    timeframe === '5s' || timeframe === '30s' ? '1m' : timeframe;

  if (pair.assetClass === 'CRYPTO' && pair.binanceSymbol) {
    try {
      const res = await fetch(
        `/api/crypto/candles?symbol=${encodeURIComponent(pair.binanceSymbol)}&interval=${upstreamTf}&limit=${limit}`
      );
      if (res.ok) {
        const data = (await res.json()) as { candles?: Candle[]; source?: string };
        if (Array.isArray(data.candles) && data.candles.length > 0) {
          const out =
            timeframe === '5s'
              ? deriveSubMinuteFrom1mCandles(data.candles, 5, pair, limit)
              : timeframe === '30s'
                ? deriveSubMinuteFrom1mCandles(data.candles, 30, pair, limit)
                : data.candles;
          return {
            candles: out,
            source: 'BINANCE_REST',
          };
        }
      }
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        candles: [],
        source: 'ERROR',
        error: errJson.error || `Network error: Live feed unavailable for ${pair.symbol}.`,
      };
    } catch {
      return {
        candles: [],
        source: 'ERROR',
        error: `Network error: Unable to reach live market server for ${pair.symbol}.`,
      };
    }
  }

  if (pair.assetClass === 'FOREX' && pair.twelveDataSymbol) {
    try {
      const res = await fetch(
        `/api/forex/candles?symbol=${encodeURIComponent(pair.twelveDataSymbol)}&interval=${upstreamTf}&outputsize=${limit}`
      );
      const data = (await res.json().catch(() => ({}))) as {
        source?: string;
        candles?: Candle[];
        error?: string;
      };

      if (res.ok && Array.isArray(data.candles) && data.candles.length > 0) {
        const out =
          timeframe === '5s'
            ? deriveSubMinuteFrom1mCandles(data.candles, 5, pair, limit)
            : timeframe === '30s'
              ? deriveSubMinuteFrom1mCandles(data.candles, 30, pair, limit)
              : data.candles;
        return {
          candles: out,
          source: data.source === 'TWELVE_DATA' ? 'TWELVE_DATA' : 'LIVE_FOREX',
        };
      }

      return {
        candles: [],
        source: 'ERROR',
        error: data.error || `Network error: Live Forex feed unavailable for ${pair.symbol}.`,
      };
    } catch {
      return {
        candles: [],
        source: 'ERROR',
        error: `Network error: Unable to reach live Forex feed for ${pair.symbol}.`,
      };
    }
  }

  return {
    candles: [],
    source: 'ERROR',
    error: `Network error: Unsupported live feed configuration for ${pair.symbol}.`,
  };
}

export async function fetchLiveTickerForPair(pair: PairDefinition): Promise<{
  price: number | null;
  timeSec: number;
  source: FeedSource;
  error?: string;
}> {
  const endpoint =
    pair.assetClass === 'CRYPTO' && pair.binanceSymbol
      ? `/api/crypto/ticker?symbol=${encodeURIComponent(pair.binanceSymbol)}`
      : `/api/forex/ticker?symbol=${encodeURIComponent(pair.twelveDataSymbol || pair.symbol)}`;

  try {
    const res = await fetch(endpoint);
    const data = (await res.json().catch(() => ({}))) as {
      price?: number;
      timeSec?: number;
      source?: string;
      error?: string;
    };
    if (res.ok && typeof data.price === 'number' && Number.isFinite(data.price)) {
      return {
        price: data.price,
        timeSec: data.timeSec ?? Math.floor(Date.now() / 1000),
        source: pair.assetClass === 'CRYPTO' ? 'BINANCE_REST' : 'LIVE_FOREX',
      };
    }
    return {
      price: null,
      timeSec: Math.floor(Date.now() / 1000),
      source: 'ERROR',
      error: data.error || `Network error: Live price unavailable for ${pair.symbol}.`,
    };
  } catch {
    return {
      price: null,
      timeSec: Math.floor(Date.now() / 1000),
      source: 'ERROR',
      error: `Network error: Check internet connection (${pair.symbol}).`,
    };
  }
}

export interface BinanceTickEvent {
  pairId: string;
  price: number;
  timeSec: number;
  timeMs: number;
}

export function createBinanceCryptoStream(
  onTick: (event: BinanceTickEvent) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  const cryptoPairs = TRADING_PAIRS.filter((p) => p.assetClass === 'CRYPTO' && p.binanceSymbol);
  if (cryptoPairs.length === 0 || typeof WebSocket === 'undefined') {
    return () => {};
  }

  // Subscribe to @trade for sub-second precision (critical for 5s and 30s turbo trades)
  const streams = cryptoPairs.map((p) => `${p.binanceSymbol!.toLowerCase()}@trade`).join('/');
  const wsUrl = `wss://stream.binance.com:9443/stream?streams=${streams}`;

  let ws: WebSocket | null = null;
  let closedByCaller = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  const lastEmitByPair: Record<string, number> = {};

  const connect = () => {
    if (closedByCaller) return;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => onStatusChange?.(true);
      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as {
            data?: { s?: string; p?: string; c?: string; E?: number; T?: number };
          };
          const ticker = parsed.data;
          const rawPrice = ticker?.p ?? ticker?.c;
          if (!ticker?.s || !rawPrice) return;
          const price = Number(rawPrice);
          if (!Number.isFinite(price)) return;

          const pairId = ticker.s.toUpperCase();
          const nowMs = Date.now();
          // Throttle per-pair emission to max 5 ticks/sec (200ms) for smooth rendering & accurate 5s tracking
          if (nowMs - (lastEmitByPair[pairId] ?? 0) < 200) return;
          lastEmitByPair[pairId] = nowMs;

          const eventMs = ticker.T ?? ticker.E ?? nowMs;
          onTick({
            pairId,
            price,
            timeSec: Math.floor(eventMs / 1000),
            timeMs: eventMs,
          });
        } catch {
          // Ignore malformed ticker frame
        }
      };
      ws.onerror = () => {
        onStatusChange?.(false);
      };
      ws.onclose = () => {
        onStatusChange?.(false);
        if (!closedByCaller) {
          reconnectTimer = setTimeout(connect, 4000);
        }
      };
    } catch {
      onStatusChange?.(false);
    }
  };

  connect();

  return () => {
    closedByCaller = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      ws.close();
    }
  };
}

export interface DiscoveredSymbolItem {
  id: string;
  symbol: string;
  label: string;
  assetClass?: string;
  binanceSymbol?: string;
}

export async function searchExchangeUsdtSymbols(query: string): Promise<DiscoveredSymbolItem[]> {
  const q = (query || '').trim().toUpperCase();
  const base = TRADING_PAIRS
    .filter((p) => !q || String(p.id).toUpperCase().includes(q) || String(p.symbol || p.label || '').toUpperCase().includes(q))
    .map((p) => ({
      id: p.id,
      symbol: p.binanceSymbol || p.symbol || p.id,
      label: p.label || p.symbol || p.id,
      assetClass: p.assetClass,
      binanceSymbol: p.binanceSymbol,
    }));

  if (base.length > 0) {
    return base;
  }

  return [
    {
      id: q || 'BTCUSDT',
      symbol: q ? (q.endsWith('USDT') ? q : `${q}USDT`) : 'BTCUSDT',
      label: q ? (q.endsWith('USDT') ? q : `${q}/USDT`) : 'BTC/USDT',
      assetClass: 'CRYPTO',
    },
  ];
}

export async function fetchExchangeCandles(options: any): Promise<any[]> {
  try {
    const res = await fetchCandlesForPair(options);
    if (Array.isArray(res)) return res;
    if (res && Array.isArray((res as any).candles)) return (res as any).candles;
    return [];
  } catch {
    return [];
  }
}

export function connectLiveKlineStream(...args: any[]): () => void {
  try {
    const stream = (createBinanceCryptoStream as any)(...args);
    if (typeof stream === 'function') return stream;
    if (stream && typeof stream.close === 'function') return () => stream.close();
    if (stream && typeof stream.disconnect === 'function') return () => stream.disconnect();
  } catch {
    // fallback no-op cleanup
  }
  return () => {};
}
