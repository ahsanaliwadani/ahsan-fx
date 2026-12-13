export type AssetClass = 'CRYPTO' | 'FOREX';
export type MarketMode = 'LIVE' | 'OTC';
export type BrokerChoice =
  | 'Quotex'
  | 'Pocket Option'
  | 'IQ Option'
  | 'Olymp Trade'
  | 'Binomo'
  | 'Exnova'
  | 'Deriv'
  | 'ExpertOption'
  | 'Binarium'
  | 'RaceOption'
  | 'IQCent'
  | 'CloseOption'
  | 'Nadex'
  | 'Finmax'
  | 'Spectre.ai'
  | 'BinaryCent'
  | 'VideForex'
  | 'Bubinga'
  | 'Alpari'
  | 'Exness'
  | 'FBS'
  | 'InstaForex'
  | 'FP Markets'
  | 'Pepperstone'
  | 'Other';
export type ExpiryOption = '5s' | '30s' | '1m' | '2m' | '3m' | '5m';
export type RiskPreset = 'CONSERVATIVE' | 'MODERATE' | 'AGGRESSIVE';
export type Timeframe = '5s' | '30s' | '1m' | '5m' | '15m';
export type SignalDirection = 'UP' | 'DOWN' | 'NO TRADE';
export type Language = 'en' | 'ur';
export type ThemePreset = 'navy' | 'obsidian';
export type ActiveTab = 'bot' | 'chart' | 'settings';
export type FeedSource = 'BINANCE_WS' | 'BINANCE_REST' | 'LIVE_FOREX' | 'TWELVE_DATA' | 'LOADING' | 'ERROR';

export interface Candle {
  time: number; // Unix timestamp in seconds (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PairDefinition {
  symbol: string;       // Display symbol e.g. 'BTC/USDT', 'EUR/USD'
  id: string;           // Canonical key e.g. 'BTCUSDT', 'EURUSD'
  binanceSymbol?: string;
  twelveDataSymbol?: string;
  assetClass: AssetClass;
  digits: number;
  basePrice: number;
  volatility: number;
  currencies: [string, string];
}

export interface IndicatorParams {
  emaFast: number;
  emaMid: number;
  emaSlow: number;
  emaMacro: number;
  rsiPeriod: number;
  rsiOverbought: number;
  rsiOversold: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  bbPeriod: number;
  bbStdDev: number;
  stochPeriod: number;
  stochSignal: number;
  atrPeriod: number;
  adxPeriod: number;
  adxMinTrend: number;
  payoutRate: number;
}

export type CategoryVote = 'UP' | 'DOWN' | 'NEUTRAL';

export interface WeightedCategoryScore {
  id: 'trend' | 'momentum' | 'priceAction' | 'volatility' | 'supportResistance';
  label: string;
  weight: number; // 30, 25, 20, 15, 10
  score: number;  // 0..weight
  vote: CategoryVote;
  detail: string;
}

export type MarketStructure = 'BULLISH_HH_HL' | 'BEARISH_LH_LL' | 'RANGING';

export interface TimeframeBias {
  timeframe: Timeframe;
  direction: CategoryVote;
  structure: MarketStructure;
  emaAligned: boolean;
  rsi: number;
  adx: number;
}

export interface IndicatorSnapshot {
  ema9: number | null;
  ema21: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi: number | null;
  macdLine: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  bbUpper: number | null;
  bbMiddle: number | null;
  bbLower: number | null;
  bbPercentB: number | null;
  stochK: number | null;
  stochD: number | null;
  atr: number | null;
  atrBaseline: number | null;
  adx: number | null;
  pdi: number | null;
  mdi: number | null;
  vwap?: number | null;
  efficiencyRatio?: number | null;
  volumeRatio?: number | null;
  choppiness?: number | null;
  supertrendDir?: 'UP' | 'DOWN' | null;
}

export interface NewsWarning {
  blocked: boolean;
  level: 'NONE' | 'HIGH_IMPACT';
  eventTitle: string | null;
  minutesAway: number | null;
  currency: string | null;
}

export interface SignalAnalysis {
  pairId: string;
  symbol: string;
  timeframe: Timeframe;
  direction: SignalDirection;
  bestDirection: 'UP' | 'DOWN';
  strength: number; // 0..100 indicator agreement score (NOT win probability)
  minStrengthRequired: number;
  higherTfAligned: boolean;
  suggestedExpiry: ExpiryOption;
  entryPrice: number;
  categories: WeightedCategoryScore[];
  reasons: string[];
  patterns: string[];
  structure: MarketStructure;
  supportLevels: number[];
  resistanceLevels: number[];
  timeframeBiases: TimeframeBias[];
  indicators: IndicatorSnapshot;
  newsWarning: NewsWarning;
  atrStatus: 'NORMAL' | 'LOW' | 'SPIKE';
  falseBreakoutFiltered?: boolean;
  breakoutQuality?: 'CONFIRMED' | 'FALSE_TRAP' | 'NONE';
  efficiencyRatio?: number;
  tickEfficiency?: number;
  qualityGrade?: 'A+' | 'A' | 'B' | 'C';
  convictionMargin?: number;
  marketRegime?: 'STRONG_TREND' | 'TRENDING' | 'MIXED' | 'CHOPPY';
  sessionTag?: 'LDN_NY_OVERLAP' | 'LONDON' | 'NEW_YORK' | 'ASIAN' | 'CRYPTO_24_7';
  evaluatedAt: number;
}

export interface BacktestEquityPoint {
  time: number;
  equityUnits: number;
}

export interface BacktestTradeSample {
  entryTime: number;
  direction: 'UP' | 'DOWN';
  strength: number;
  entryPrice: number;
  exitPrice: number;
  outcome: 'WIN' | 'LOSS' | 'TIE';
  pnlUnits: number;
}

export interface BacktestResult {
  pairId: string;
  symbol: string;
  timeframe: Timeframe;
  candlesTested: number;
  expiryBars: number;
  payoutRate: number;
  breakEvenWinRate: number; // 54.1% at 85% payout
  totalTrades: number;
  wins: number;
  losses: number;
  ties: number;
  winRate: number;
  maxLosingStreak: number;
  profitFactor: number;
  netReturnUnits: number;
  recommended: boolean; // false ("Not recommended") when winRate < 55
  equityCurve: BacktestEquityPoint[];
  recentTrades: BacktestTradeSample[];
  computedAt: number;
}

export interface PairRanking {
  pairId: string;
  symbol: string;
  assetClass: AssetClass;
  price: number;
  changePct: number;
  direction: SignalDirection;
  strength: number;
  reasons: string[];
  recommendedBacktest: boolean;
  backtestWinRate: number | null;
  qualityGrade?: 'A+' | 'A' | 'B' | 'C';
  regime?: 'STRONG_TREND' | 'TRENDING' | 'MIXED' | 'CHOPPY';
}

export interface SignalHistoryEntry {
  id: string;
  timestamp: number;
  pairId: string;
  symbol: string;
  timeframe: Timeframe;
  marketMode: MarketMode;
  broker: BrokerChoice;
  direction: 'UP' | 'DOWN';
  strength: number;
  expiry: ExpiryOption;
  entryPrice: number;
  exitPrice?: number;
  outcome: 'PENDING' | 'WIN' | 'LOSS' | 'TIE';
}

export interface JournalTrade {
  id: string;
  signalId?: string;
  timestamp: number;
  dateKey: string; // YYYY-MM-DD local date
  pairId: string;
  symbol: string;
  direction: 'UP' | 'DOWN';
  expiry: ExpiryOption;
  stake: number;
  payoutRate: number;
  outcome: 'WIN' | 'LOSS';
  pnl: number;
  strength: number;
  notes?: string;
}

export interface RiskSettings {
  accountBalance: number;
  riskPctPerTrade: number; // default 1.5% (1-2%) — no martingale
  dailyLossLimitPct: number; // default 5%
  maxTradesPerDay: number; // default 8
}

export interface EconomicEvent {
  id: string;
  timeUtc: number; // Unix seconds
  currency: string;
  title: string;
  impact: 'HIGH' | 'MEDIUM';
  forecast: string;
  previous: string;
}

export interface AppSettings {
  twelveDataApiKey: string;
  demoMode: boolean;
  marketMode: MarketMode;
  broker: BrokerChoice;
  expiry: ExpiryOption;
  riskLevel: RiskPreset;
  soundAlerts: boolean;
  browserAlerts: boolean;
  nearCloseSeconds: number; // 10-15s window before candle close
  language: Language;
  theme: ThemePreset;
  indicatorParams: IndicatorParams;
  risk: RiskSettings;
}

export interface ChartOverlays {
  ema9: boolean;
  ema21: boolean;
  ema50: boolean;
  ema200: boolean;
  bb: boolean;
  sr: boolean;
}
