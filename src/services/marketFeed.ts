import { Candle, FeedSource, PairDefinition, Timeframe } from '../types/trading';
import { TRADING_PAIRS } from '../engine/constants';
import { aggregateCandles } from '../engine/indicators';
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
      // Use real 1s market candles from Binance for 5s and 30s turbo timeframes
      if (timeframe === '5s' || timeframe === '30s') {
        try {
          const res1s = await fetch(
            `/api/crypto/candles?symbol=${encodeURIComponent(pair.binanceSymbol)}&interval=1s&limit=1000`
          );
          if (res1s.ok) {
            const d1s = (await res1s.json()) as { candles?: Candle[] };
            if (Array.isArray(d1s.candles) && d1s.candles.length >= 120) {
              if (timeframe === '5s') {
                const real5s = aggregateCandles(d1s.candles, 5);
                if (real5s.length >= 60) {
                  return { candles: real5s.slice(-limit), source: 'BINANCE_REST' };
                }
              } else {
                const real30s = aggregateCandles(d1s.candles, 30);
                if (real30s.length >= 20) {
                  const res1m = await fetch(
                    `/api/crypto/candles?symbol=${encodeURIComponent(pair.binanceSymbol)}&interval=1m&limit=240`
                  );
                  if (res1m.ok) {
                    const d1m = (await res1m.json()) as { candles?: Candle[] };
                    if (Array.isArray(d1m.candles) && d1m.candles.length > 0) {
                      const base30 = deriveSubMinuteFrom1mCandles(d1m.candles, 30, pair, limit);
                      const realStart = real30s[0].time;
                      const merged = [...base30.filter((b) => b.time < realStart), ...real30s].slice(-limit);
                      return { candles: merged, source: 'BINANCE_REST' };
                    }
                  }
                  return { candles: real30s.slice(-limit), source: 'BINANCE_REST' };
                }
              }
            }
          }
        } catch {
          // Fall back cleanly to 1m -> sub-minute derivation below
        }
      }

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
  const wsHosts = [
    `wss://stream.binance.com:9443/stream?streams=${streams}`,
    `wss://data-stream.binance.vision/stream?streams=${streams}`,
  ];

  let ws: WebSocket | null = null;
  let closedByCaller = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let hostIndex = 0;
  const lastEmitByPair: Record<string, number> = {};

  const connect = () => {
    if (closedByCaller) return;
    const wsUrl = wsHosts[hostIndex % wsHosts.length];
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
          hostIndex = (hostIndex + 1) % wsHosts.length;
          reconnectTimer = setTimeout(connect, 3000);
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
