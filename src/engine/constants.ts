import { ExpiryOption, IndicatorParams, PairDefinition, RiskPreset, RiskSettings } from '../types/trading';

export const CORE_PAIRS: PairDefinition[] = [
  {
    id: 'BTCUSDT',
    symbol: 'BTC/USDT',
    binanceSymbol: 'BTCUSDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    digits: 2,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 65000,
    volatility: 0.02,
  },
  {
    id: 'ETHUSDT',
    symbol: 'ETH/USDT',
    binanceSymbol: 'ETHUSDT',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    digits: 2,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 3500,
    volatility: 0.025,
  },
  {
    id: 'BNBUSDT',
    symbol: 'BNB/USDT',
    binanceSymbol: 'BNBUSDT',
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    digits: 2,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 600,
    volatility: 0.025,
  },
  {
    id: 'SOLUSDT',
    symbol: 'SOL/USDT',
    binanceSymbol: 'SOLUSDT',
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    digits: 2,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 180,
    volatility: 0.03,
  },
  {
    id: 'XRPUSDT',
    symbol: 'XRP/USDT',
    binanceSymbol: 'XRPUSDT',
    baseAsset: 'XRP',
    quoteAsset: 'USDT',
    digits: 4,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 0.6,
    volatility: 0.035,
  },
  {
    id: 'DOGEUSDT',
    symbol: 'DOGE/USDT',
    binanceSymbol: 'DOGEUSDT',
    baseAsset: 'DOGE',
    quoteAsset: 'USDT',
    digits: 5,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 0.15,
    volatility: 0.04,
  },
  {
    id: 'ADAUSDT',
    symbol: 'ADA/USDT',
    binanceSymbol: 'ADAUSDT',
    baseAsset: 'ADA',
    quoteAsset: 'USDT',
    digits: 4,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 0.5,
    volatility: 0.035,
  },
  {
    id: 'LTCUSDT',
    symbol: 'LTC/USDT',
    binanceSymbol: 'LTCUSDT',
    baseAsset: 'LTC',
    quoteAsset: 'USDT',
    digits: 2,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 90,
    volatility: 0.025,
  },
  {
    id: 'EURUSDT',
    symbol: 'EUR/USDT',
    binanceSymbol: 'EURUSDT',
    baseAsset: 'EUR',
    quoteAsset: 'USDT',
    digits: 4,
    isCore: true,
    assetClass: 'FOREX',
    basePrice: 1.08,
    volatility: 0.008,
  },
  {
    id: 'GBPUSDT',
    symbol: 'GBP/USDT',
    binanceSymbol: 'GBPUSDT',
    baseAsset: 'GBP',
    quoteAsset: 'USDT',
    digits: 4,
    isCore: true,
    assetClass: 'FOREX',
    basePrice: 1.27,
    volatility: 0.009,
  },
  {
    id: 'PAXGUSDT',
    symbol: 'PAXG/USDT',
    binanceSymbol: 'PAXGUSDT',
    baseAsset: 'PAXG',
    quoteAsset: 'USDT',
    digits: 2,
    isCore: true,
    assetClass: 'CRYPTO',
    basePrice: 2300,
    volatility: 0.015,
    note: 'Gold proxy (PAX Gold)',
  },
];

export const DEFAULT_INDICATOR_PARAMS: IndicatorParams = {
  emaFast: 9,
  emaMid: 21,
  emaSlow: 50,
  emaMacro: 200,
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  bbPeriod: 20,
  bbStdDev: 2,
  stochPeriod: 14,
  stochSignal: 3,
  atrPeriod: 14,
  adxPeriod: 14,
  adxTrendThreshold: 25,
  payoutRate: 0.85,
};

export const RISK_PRESET_THRESHOLDS: Record<RiskPreset, number> = {
  CONSERVATIVE: 80,
  MODERATE: 70,
  AGGRESSIVE: 60,
};

export const BREAK_EVEN_WIN_RATE_85 = 54.1; // 1 / (1 + 0.85) = 54.054%
export const TRADABLE_MIN_OOS_WIN_RATE = 56.0;
export const TRADABLE_MIN_TEST_TRADES = 30;
export const STRICT_MIN_OOS_WIN_RATE = 55.0;
export const LIVE_AUTO_PAUSE_WIN_RATE = 52.0;
export const LIVE_AUTO_PAUSE_WINDOW = 30;

export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  accountBalance: 1000,
  riskPctPerTrade: 1.5,
  dailyLossLimitPct: 5,
  maxTradesPerDay: 8,
};

export function inferPriceDigits(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 4;
  if (price >= 1000) return 2;
  if (price >= 20) return 2;
  if (price >= 1) return 4;
  if (price >= 0.05) return 5;
  return 6;
}

export function createCustomPairDefinition(rawSymbol: string, samplePrice?: number): PairDefinition {
  const clean = rawSymbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const existing = CORE_PAIRS.find((p) => p.id === clean || p.binanceSymbol === clean);
  if (existing) return existing;

  const baseAsset = clean.endsWith('USDT') && clean.length > 4 ? clean.slice(0, -4) : clean;
  const quoteAsset = clean.endsWith('USDT') ? 'USDT' : 'USDT';
  const symbol = `${baseAsset}/${quoteAsset}`;
  const price = samplePrice ?? 100;

  return {
    id: clean,
    symbol,
    binanceSymbol: clean,
    baseAsset,
    quoteAsset,
    digits: inferPriceDigits(price),
    isCore: false,
    assetClass: 'CRYPTO',
    basePrice: price,
    volatility: 0.025,
  };
}

export function getPairDefinition(pairId: string, customPairs: PairDefinition[] = []): PairDefinition {
  const clean = pairId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (
    CORE_PAIRS.find((p) => p.id === clean) ??
    customPairs.find((p) => p.id === clean) ??
    createCustomPairDefinition(clean)
  );
}

export function expiryToMinutes(expiry: ExpiryOption): number {
  if (expiry === '1m') return 1;
  if (expiry === '2m') return 2;
  if (expiry === '3m') return 3;
  return 5;
}

export function minutesToExpiry(minutes: number): ExpiryOption {
  if (minutes <= 1) return '1m';
  if (minutes === 2) return '2m';
  if (minutes === 3) return '3m';
  return '5m';
}

export const TRADING_PAIRS = CORE_PAIRS;

export function getPairById(pairId: string, customPairs: PairDefinition[] = []): PairDefinition {
  return getPairDefinition(pairId, customPairs);
}
