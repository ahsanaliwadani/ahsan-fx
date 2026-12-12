import {
  BrokerChoice,
  ExpiryOption,
  IndicatorParams,
  PairDefinition,
  RiskPreset,
  RiskSettings,
} from '../types/trading';

export const TRADING_PAIRS: PairDefinition[] = [
  {
    id: 'BTCUSDT',
    symbol: 'BTC/USDT',
    binanceSymbol: 'BTCUSDT',
    assetClass: 'CRYPTO',
    digits: 2,
    basePrice: 65000,
    volatility: 0.0025,
    currencies: ['BTC', 'USDT'],
  },
  {
    id: 'ETHUSDT',
    symbol: 'ETH/USDT',
    binanceSymbol: 'ETHUSDT',
    assetClass: 'CRYPTO',
    digits: 2,
    basePrice: 3500,
    volatility: 0.003,
    currencies: ['ETH', 'USDT'],
  },
  {
    id: 'SOLUSDT',
    symbol: 'SOL/USDT',
    binanceSymbol: 'SOLUSDT',
    assetClass: 'CRYPTO',
    digits: 2,
    basePrice: 180,
    volatility: 0.0038,
    currencies: ['SOL', 'USDT'],
  },
  {
    id: 'BNBUSDT',
    symbol: 'BNB/USDT',
    binanceSymbol: 'BNBUSDT',
    assetClass: 'CRYPTO',
    digits: 2,
    basePrice: 600,
    volatility: 0.003,
    currencies: ['BNB', 'USDT'],
  },
  {
    id: 'XRPUSDT',
    symbol: 'XRP/USDT',
    binanceSymbol: 'XRPUSDT',
    assetClass: 'CRYPTO',
    digits: 4,
    basePrice: 0.6,
    volatility: 0.004,
    currencies: ['XRP', 'USDT'],
  },
  {
    id: 'EURUSD',
    symbol: 'EUR/USD',
    twelveDataSymbol: 'EUR/USD',
    assetClass: 'FOREX',
    digits: 5,
    basePrice: 1.085,
    volatility: 0.00055,
    currencies: ['EUR', 'USD'],
  },
  {
    id: 'GBPUSD',
    symbol: 'GBP/USD',
    twelveDataSymbol: 'GBP/USD',
    assetClass: 'FOREX',
    digits: 5,
    basePrice: 1.27,
    volatility: 0.00065,
    currencies: ['GBP', 'USD'],
  },
  {
    id: 'USDJPY',
    symbol: 'USD/JPY',
    twelveDataSymbol: 'USD/JPY',
    assetClass: 'FOREX',
    digits: 3,
    basePrice: 152.0,
    volatility: 0.00065,
    currencies: ['USD', 'JPY'],
  },
  {
    id: 'AUDUSD',
    symbol: 'AUD/USD',
    twelveDataSymbol: 'AUD/USD',
    assetClass: 'FOREX',
    digits: 5,
    basePrice: 0.66,
    volatility: 0.00065,
    currencies: ['AUD', 'USD'],
  },
  {
    id: 'USDCAD',
    symbol: 'USD/CAD',
    twelveDataSymbol: 'USD/CAD',
    assetClass: 'FOREX',
    digits: 5,
    basePrice: 1.37,
    volatility: 0.00055,
    currencies: ['USD', 'CAD'],
  },
  {
    id: 'EURJPY',
    symbol: 'EUR/JPY',
    twelveDataSymbol: 'EUR/JPY',
    assetClass: 'FOREX',
    digits: 3,
    basePrice: 164.0,
    volatility: 0.0007,
    currencies: ['EUR', 'JPY'],
  },
];

export const BROKER_CHOICES: BrokerChoice[] = [
  'Quotex',
  'Pocket Option',
  'IQ Option',
  'Olymp Trade',
  'Binomo',
  'Exnova',
  'Deriv',
  'Bubinga',
  'Alpari',
  'Other',
];

export const EXPIRY_OPTIONS: ExpiryOption[] = ['5s', '30s', '1m', '2m', '3m', '5m'];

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
  adxMinTrend: 20,
  payoutRate: 0.85,
};

export const RISK_PRESET_THRESHOLDS: Record<RiskPreset, number> = {
  CONSERVATIVE: 80,
  MODERATE: 70,
  AGGRESSIVE: 60,
};

export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  accountBalance: 1000,
  riskPctPerTrade: 1.5,
  dailyLossLimitPct: 5,
  maxTradesPerDay: 8,
};

export const BREAK_EVEN_WIN_RATE_85 = 54.1; // 1 / (1 + 0.85) = 54.054%

export function getPairById(pairId: string): PairDefinition {
  const clean = pairId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return TRADING_PAIRS.find((p) => p.id === clean) ?? TRADING_PAIRS[0];
}
