import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  ActiveTab,
  AppSettings,
  AssetClass,
  BacktestResult,
  Candle,
  ChartOverlays,
  ExpiryOption,
  FeedSource,
  IndicatorParams,
  JournalTrade,
  PairRanking,
  RiskSettings,
  SignalAnalysis,
  SignalHistoryEntry,
  Timeframe,
} from '../types/trading';
import { analyzeMarketSignal, LiveTickPoint, rankPairs } from '../engine/analyzer';
import { runStrategyBacktest } from '../engine/backtester';
import { DEFAULT_INDICATOR_PARAMS, DEFAULT_RISK_SETTINGS, getPairById, TRADING_PAIRS } from '../engine/constants';
import { aggregateCandles } from '../engine/indicators';
import { deriveSubMinuteFrom1mCandles, timeframeSeconds } from '../services/demoFeed';
import { fetchCandlesForPair, fetchLiveTickerForPair } from '../services/marketFeed';
import { playSignalChime, sendBrowserSignalNotification } from '../services/alerts';

export function getTodayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function expiryOptionToSeconds(expiry: ExpiryOption): number {
  if (expiry === '5s') return 5;
  if (expiry === '30s') return 30;
  if (expiry === '2m') return 120;
  if (expiry === '3m') return 180;
  if (expiry === '5m') return 300;
  return 60;
}

export function expiryToAnalysisTimeframe(expiry: ExpiryOption, fallbackTf: Timeframe): Timeframe {
  if (expiry === '5s') return '5s';
  if (expiry === '30s') return '30s';
  if (expiry === '5m') return '5m';
  if (fallbackTf === '5s' || fallbackTf === '30s') return '1m';
  return fallbackTf;
}

export type BotPhase = 'IDLE' | 'ANALYZING' | 'RESULT';

interface AnalyzerState {
  activeTab: ActiveTab;
  selectedPairId: string;
  timeframe: Timeframe;
  engineRunning: boolean;
  botPhase: BotPhase;
  analysisProgress: number;
  assetFilter: 'ALL' | AssetClass;
  searchQuery: string;
  watchedPairIds: string[];
  overlays: ChartOverlays;
  settings: AppSettings;

  // Live Market Data (in-memory, zero demo simulation)
  candlesByPair: Record<string, Partial<Record<Timeframe, Candle[]>>>;
  livePriceByPair: Record<string, number>;
  liveTicksByPair: Record<string, LiveTickPoint[]>;
  feedSourceByPair: Record<string, FeedSource>;
  feedErrorByPair: Record<string, string | null>;
  loadingPair: Record<string, boolean>;
  binanceWsConnected: boolean;

  // Computed Analysis, Backtests & Active Expiry Window
  signalsByPair: Record<string, SignalAnalysis>;
  activeBotTradeSignal: SignalAnalysis | null;
  backtestsByPair: Record<string, BacktestResult>;
  rankings: PairRanking[];
  lastAlertKey: string | null;
  activeExpiryWindow: {
    signalId: string;
    pairId: string;
    symbol: string;
    direction: 'UP' | 'DOWN';
    expiry: ExpiryOption;
    startedAtMs: number;
    endsAtMs: number;
    entryPrice: number;
  } | null;
  lastCompletedTrade: {
    signalId: string;
    symbol: string;
    direction: 'UP' | 'DOWN';
    expiry: ExpiryOption;
    entryPrice: number;
    exitPrice: number;
    outcome: 'WIN' | 'LOSS' | 'TIE';
    resolvedAtMs: number;
  } | null;

  // AI Signal Explanation (Gemini writes human explanation only)
  aiExplanation: { key: string; text: string | null; loading: boolean; error: string | null };

  // Persisted Signal History & Trade Journal
  signalHistory: SignalHistoryEntry[];
  journal: JournalTrade[];

  // Actions
  setActiveTab: (tab: ActiveTab) => void;
  setSelectedPair: (pairId: string) => void;
  setTimeframe: (tf: Timeframe) => void;
  setEngineRunning: (running: boolean) => void;
  toggleEngineRunning: () => void;
  startBotAnalysis: () => void;
  stopBot: () => void;
  analyzeBestPair: (pairId: string) => void;
  triggerBotTradeTimer: () => void;
  setAssetFilter: (filter: 'ALL' | AssetClass) => void;
  setSearchQuery: (q: string) => void;
  toggleWatchedPair: (pairId: string) => void;
  toggleOverlay: (key: keyof ChartOverlays) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
  updateIndicatorParams: (partial: Partial<IndicatorParams>) => void;
  updateRiskSettings: (partial: Partial<RiskSettings>) => void;
  resetIndicatorDefaults: () => void;

  initializeMarketData: () => Promise<void>;
  loadPairData: (pairId: string) => Promise<void>;
  pollSelectedLiveFeed: () => Promise<void>;
  applyLivePriceTick: (pairId: string, price: number, timeSec?: number, timeMs?: number) => void;
  setBinanceWsConnected: (connected: boolean) => void;
  recomputeAllSignals: () => void;
  runBacktestAll: () => Promise<void>;
  runBacktestForPair: (pairId: string) => BacktestResult;

  requestAiExplanation: () => Promise<void>;
  updateSignalOutcome: (signalId: string, outcome: 'WIN' | 'LOSS' | 'TIE') => void;
  clearSignalHistory: () => void;
  logJournalTrade: (trade: Omit<JournalTrade, 'id' | 'timestamp' | 'dateKey' | 'pnl'>) => void;
  deleteJournalTrade: (id: string) => void;
  clearJournal: () => void;
}

let botAnalysisTimers: Array<ReturnType<typeof setTimeout>> = [];
let pollInFlight = false;
const lastLoadedAtByPair: Record<string, number> = {};
const lastTickAtByPair: Record<string, number> = {};
const tickerFailStreakByPair: Record<string, number> = {};

function clearBotAnalysisTimers() {
  for (const timer of botAnalysisTimers) {
    clearTimeout(timer);
  }
  botAnalysisTimers = [];
}

export const useAnalyzerStore = create<AnalyzerState>()(
  persist(
    (set, get) => ({
      activeTab: 'bot',
      selectedPairId: 'BTCUSDT',
      timeframe: '1m',
      engineRunning: false,
      botPhase: 'IDLE',
      analysisProgress: 0,
      assetFilter: 'ALL',
      searchQuery: '',
      watchedPairIds: TRADING_PAIRS.map((p) => p.id),
      overlays: {
        ema9: true,
        ema21: true,
        ema50: true,
        ema200: false,
        bb: false,
        sr: true,
      },
      settings: {
        twelveDataApiKey: '',
        demoMode: false,
        marketMode: 'LIVE',
        broker: 'Quotex',
        expiry: '1m',
        riskLevel: 'MODERATE',
        soundAlerts: true,
        browserAlerts: false,
        nearCloseSeconds: 15,
        language: 'en',
        theme: 'navy',
        indicatorParams: DEFAULT_INDICATOR_PARAMS,
        risk: DEFAULT_RISK_SETTINGS,
      },

      candlesByPair: {},
      livePriceByPair: {},
      liveTicksByPair: {},
      feedSourceByPair: { BTCUSDT: 'LOADING' },
      feedErrorByPair: {},
      loadingPair: { BTCUSDT: true },
      binanceWsConnected: false,

      signalsByPair: {},
      activeBotTradeSignal: null,
      backtestsByPair: {},
      rankings: [],
      lastAlertKey: null,
      activeExpiryWindow: null,
      lastCompletedTrade: null,

      aiExplanation: { key: '', text: null, loading: false, error: null },
      signalHistory: [],
      journal: [],

      setActiveTab: (activeTab) => set({ activeTab }),

      setSelectedPair: (pairId) => {
        const { activeExpiryWindow, botPhase } = get();
        set({
          selectedPairId: pairId,
          aiExplanation: { key: '', text: null, loading: false, error: null },
        });
        if (botPhase === 'RESULT' && !activeExpiryWindow) {
          get().startBotAnalysis();
        } else {
          void get().loadPairData(pairId);
        }
      },

      setTimeframe: (timeframe) => {
        set({
          timeframe,
          aiExplanation: { key: '', text: null, loading: false, error: null },
        });
        void get().loadPairData(get().selectedPairId);
        get().recomputeAllSignals();
      },

      startBotAnalysis: () => {
        clearBotAnalysisTimers();
        const targetPairId = get().selectedPairId;
        const startedAtMs = Date.now();
        const initialExpiry = get().settings.expiry;
        const isTurboExpiry = initialExpiry === '5s' || initialExpiry === '30s';
        const maxScanMs = isTurboExpiry ? 12_000 : 20_000;
        const pollMs = 450;

        set({
          engineRunning: true,
          botPhase: 'ANALYZING',
          analysisProgress: 14,
          activeBotTradeSignal: null,
          activeExpiryWindow: null,
          lastCompletedTrade: null,
          aiExplanation: { key: '', text: null, loading: false, error: null },
        });

        const targetPair = getPairById(targetPairId);
        const freshThresholdMs =
          targetPair.assetClass === 'CRYPTO' && isTurboExpiry ? 8_000 : 30_000;
        const hasFreshCandles =
          Boolean(get().candlesByPair[targetPairId]?.['1m']?.length) &&
          startedAtMs - (lastLoadedAtByPair[targetPairId] ?? 0) < freshThresholdMs;
        if (!hasFreshCandles) {
          void get().loadPairData(targetPairId);
        } else if (targetPair.assetClass === 'FOREX') {
          void get().pollSelectedLiveFeed();
        }
        get().recomputeAllSignals();

        let lastBackgroundRefreshMs = startedAtMs;

        const evaluateScanTick = () => {
          const state = get();
          if (!state.engineRunning || state.botPhase !== 'ANALYZING') return;

          const nowMs = Date.now();
          const elapsedMs = nowMs - startedAtMs;
          const isFinalCheck = elapsedMs >= maxScanMs;

          // Periodically refresh Forex ticker or Crypto 1s bars during active sniper scan
          if (nowMs - lastBackgroundRefreshMs >= (targetPair.assetClass === 'FOREX' ? 2200 : 5000)) {
            lastBackgroundRefreshMs = nowMs;
            if (targetPair.assetClass === 'FOREX') {
              void get().pollSelectedLiveFeed();
            } else if (isTurboExpiry) {
              void get().loadPairData(state.selectedPairId);
            }
          }

          get().recomputeAllSignals();

          const {
            selectedPairId,
            candlesByPair,
            feedErrorByPair,
            livePriceByPair,
            liveTicksByPair,
            timeframe,
            settings,
            journal,
            signalHistory,
          } = get();

          const pair = getPairById(selectedPairId);
          const mtf = candlesByPair[selectedPairId];
          const hasCandles = Boolean(mtf?.['1m'] && mtf['1m'].length > 0);
          const hasNetworkError = Boolean(feedErrorByPair[selectedPairId]) && !hasCandles;

          if (!hasCandles) {
            if (hasNetworkError || isFinalCheck) {
              clearBotAnalysisTimers();
              set({
                engineRunning: false,
                botPhase: 'IDLE',
                analysisProgress: 0,
                activeBotTradeSignal: null,
                activeExpiryWindow: null,
              });
              return;
            }
            set({ analysisProgress: Math.min(36, Math.round(14 + (elapsedMs / maxScanMs) * 76)) });
            botAnalysisTimers.push(setTimeout(evaluateScanTick, pollMs));
            return;
          }

          const chosenExpiry = settings.expiry;
          const evalTf = expiryToAnalysisTimeframe(chosenExpiry, timeframe);
          const recentMtf = {
            '5s': mtf?.['5s']?.slice(-720),
            '30s': mtf?.['30s']?.slice(-360),
            '1m': mtf?.['1m']?.slice(-280) ?? [],
            '5m': mtf?.['5m']?.slice(-280) ?? [],
            '15m': mtf?.['15m']?.slice(-280) ?? [],
          };

          const sig = analyzeMarketSignal({
            pair,
            timeframe: evalTf,
            mtfCandles: recentMtf,
            riskLevel: settings.riskLevel,
            params: settings.indicatorParams,
            nowMs,
            recentTicks: liveTicksByPair[selectedPairId] ?? [],
          });

          const today = getTodayDateKey();
          const todayTrades = journal.filter((t) => t.dateKey === today);
          const todayPnl = todayTrades.reduce((sum, t) => sum + t.pnl, 0);
          const maxLossAmt = (settings.risk.accountBalance * settings.risk.dailyLossLimitPct) / 100;
          const locked =
            todayTrades.length >= settings.risk.maxTradesPerDay || todayPnl <= -Math.abs(maxLossAmt);

          if (locked) {
            clearBotAnalysisTimers();
            set({
              botPhase: 'RESULT',
              analysisProgress: 100,
              activeBotTradeSignal: sig,
              activeExpiryWindow: null,
            });
            return;
          }

          const aggressiveHighConvictionOverride =
            isFinalCheck &&
            sig.direction === 'NO TRADE' &&
            settings.riskLevel === 'AGGRESSIVE' &&
            (sig.convictionMargin ?? 0) >= 24 &&
            sig.marketRegime !== 'CHOPPY' &&
            !sig.falseBreakoutFiltered &&
            sig.strength >= 58;

          const readyToEnter =
            elapsedMs >= 680 &&
            (sig.direction !== 'NO TRADE' || aggressiveHighConvictionOverride);

          if (readyToEnter) {
            clearBotAnalysisTimers();
            const tradeDir: 'UP' | 'DOWN' =
              sig.direction === 'NO TRADE' ? sig.bestDirection : sig.direction;
            const liveSpot = livePriceByPair[selectedPairId] ?? sig.entryPrice;
            const resolvedSignal: SignalAnalysis = {
              ...sig,
              direction: tradeDir,
              entryPrice: liveSpot,
              reasons:
                sig.direction === 'NO TRADE'
                  ? [
                      `Aggressive edge scan lock: ${tradeDir} (Margin +${sig.convictionMargin ?? 0}, Str ${sig.strength}/100).`,
                      ...sig.reasons.slice(0, 2),
                    ]
                  : sig.reasons,
            };

            const signalId = `${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
            const endsAtMs = nowMs + expiryOptionToSeconds(chosenExpiry) * 1000;

            const newEntry: SignalHistoryEntry = {
              id: signalId,
              timestamp: nowMs,
              pairId: resolvedSignal.pairId,
              symbol: resolvedSignal.symbol,
              timeframe: evalTf,
              marketMode: settings.marketMode,
              broker: settings.broker,
              direction: tradeDir,
              strength: resolvedSignal.strength,
              expiry: chosenExpiry,
              entryPrice: liveSpot,
              outcome: 'PENDING',
            };

            if (settings.soundAlerts) {
              playSignalChime(tradeDir);
            }
            if (settings.browserAlerts) {
              sendBrowserSignalNotification({
                symbol: resolvedSignal.symbol,
                direction: tradeDir,
                strength: resolvedSignal.strength,
                expiry: chosenExpiry,
                entryPrice: liveSpot.toFixed(pair.digits),
              });
            }

            set({
              botPhase: 'RESULT',
              analysisProgress: 100,
              activeBotTradeSignal: resolvedSignal,
              activeExpiryWindow: {
                signalId,
                pairId: selectedPairId,
                symbol: resolvedSignal.symbol,
                direction: tradeDir,
                expiry: chosenExpiry,
                startedAtMs: nowMs,
                endsAtMs,
                entryPrice: liveSpot,
              },
              signalHistory: [newEntry, ...signalHistory].slice(0, 50),
            });
            return;
          }

          if (isFinalCheck) {
            clearBotAnalysisTimers();
            set({
              botPhase: 'RESULT',
              analysisProgress: 100,
              activeBotTradeSignal: sig,
              activeExpiryWindow: null,
            });
            return;
          }

          set({
            analysisProgress: Math.min(94, Math.round(14 + (elapsedMs / maxScanMs) * 80)),
          });
          botAnalysisTimers.push(setTimeout(evaluateScanTick, pollMs));
        };

        botAnalysisTimers.push(setTimeout(evaluateScanTick, 420));
      },

      stopBot: () => {
        clearBotAnalysisTimers();
        set({
          engineRunning: false,
          botPhase: 'IDLE',
          analysisProgress: 0,
          activeBotTradeSignal: null,
          activeExpiryWindow: null,
        });
      },

      analyzeBestPair: (pairId) => {
        set({
          selectedPairId: pairId,
          aiExplanation: { key: '', text: null, loading: false, error: null },
        });
        get().startBotAnalysis();
      },

      setEngineRunning: (running) => {
        if (running) {
          get().startBotAnalysis();
        } else {
          get().stopBot();
        }
      },

      toggleEngineRunning: () => {
        if (get().engineRunning) {
          get().stopBot();
        } else {
          get().startBotAnalysis();
        }
      },

      triggerBotTradeTimer: () => {
        const {
          engineRunning,
          botPhase,
          selectedPairId,
          activeBotTradeSignal,
          signalsByPair,
          livePriceByPair,
          settings,
          activeExpiryWindow,
          signalHistory,
          journal,
        } = get();
        if (!engineRunning || botPhase !== 'RESULT' || activeExpiryWindow) return;

        const activeSignal = activeBotTradeSignal ?? signalsByPair[selectedPairId];
        if (!activeSignal || activeSignal.direction === 'NO TRADE') return;

        const today = getTodayDateKey();
        const todayTrades = journal.filter((t) => t.dateKey === today);
        const todayPnl = todayTrades.reduce((sum, t) => sum + t.pnl, 0);
        const maxLossAmt = (settings.risk.accountBalance * settings.risk.dailyLossLimitPct) / 100;
        if (todayTrades.length >= settings.risk.maxTradesPerDay || todayPnl <= -Math.abs(maxLossAmt)) {
          return;
        }

        const nowMs = Date.now();
        const chosenExpiry = settings.expiry || activeSignal.suggestedExpiry;
        const signalId = `${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
        const endsAtMs = nowMs + expiryOptionToSeconds(chosenExpiry) * 1000;
        const liveEntryPrice = livePriceByPair[selectedPairId] ?? activeSignal.entryPrice;

        const newEntry: SignalHistoryEntry = {
          id: signalId,
          timestamp: nowMs,
          pairId: activeSignal.pairId,
          symbol: activeSignal.symbol,
          timeframe: activeSignal.timeframe,
          marketMode: settings.marketMode,
          broker: settings.broker,
          direction: activeSignal.direction,
          strength: activeSignal.strength,
          expiry: chosenExpiry,
          entryPrice: liveEntryPrice,
          outcome: 'PENDING',
        };

        if (settings.soundAlerts) {
          playSignalChime(activeSignal.direction);
        }

        set({
          activeExpiryWindow: {
            signalId,
            pairId: selectedPairId,
            symbol: activeSignal.symbol,
            direction: activeSignal.direction,
            expiry: chosenExpiry,
            startedAtMs: nowMs,
            endsAtMs,
            entryPrice: liveEntryPrice,
          },
          lastCompletedTrade: null,
          signalHistory: [newEntry, ...signalHistory].slice(0, 50),
        });
      },

      setAssetFilter: (assetFilter) => set({ assetFilter }),
      setSearchQuery: (searchQuery) => set({ searchQuery }),

      toggleWatchedPair: (pairId) => {
        set((state) => {
          const exists = state.watchedPairIds.includes(pairId);
          const next = exists
            ? state.watchedPairIds.filter((id) => id !== pairId)
            : [...state.watchedPairIds, pairId];
          return { watchedPairIds: next.length > 0 ? next : [pairId] };
        });
        get().recomputeAllSignals();
      },

      toggleOverlay: (key) =>
        set((state) => ({
          overlays: { ...state.overlays, [key]: !state.overlays[key] },
        })),

      updateSettings: (partial) => {
        set((state) => {
          let nextTimeframe = state.timeframe;
          if (partial.expiry === '5s') nextTimeframe = '5s';
          else if (partial.expiry === '30s') nextTimeframe = '30s';
          else if (
            partial.expiry &&
            (state.timeframe === '5s' || state.timeframe === '30s')
          ) {
            nextTimeframe = '1m';
          }
          return {
            timeframe: nextTimeframe,
            settings: { ...state.settings, ...partial, demoMode: false },
          };
        });
        get().recomputeAllSignals();
      },

      updateIndicatorParams: (partial) => {
        set((state) => ({
          settings: {
            ...state.settings,
            indicatorParams: { ...state.settings.indicatorParams, ...partial },
          },
        }));
        get().recomputeAllSignals();
      },

      updateRiskSettings: (partial) =>
        set((state) => ({
          settings: {
            ...state.settings,
            risk: { ...state.settings.risk, ...partial },
          },
        })),

      resetIndicatorDefaults: () => {
        set((state) => ({
          settings: {
            ...state.settings,
            indicatorParams: DEFAULT_INDICATOR_PARAMS,
          },
        }));
        get().recomputeAllSignals();
      },

      setBinanceWsConnected: (binanceWsConnected) => set({ binanceWsConnected }),

      initializeMarketData: async () => {
        const selected = get().selectedPairId;
        await get().loadPairData(selected);

        const others = TRADING_PAIRS.filter((p) => p.id !== selected);
        for (let i = 0; i < others.length; i += 2) {
          const batch = others.slice(i, i + 2);
          await Promise.allSettled(batch.map((pair) => get().loadPairData(pair.id)));
          if (i + 2 < others.length) {
            await new Promise((resolve) => setTimeout(resolve, 140));
          }
        }
        get().recomputeAllSignals();
      },

      loadPairData: async (pairId) => {
        const pair = getPairById(pairId);
        set((state) => ({
          loadingPair: { ...state.loadingPair, [pairId]: true },
          feedSourceByPair: {
            ...state.feedSourceByPair,
            [pairId]: state.feedSourceByPair[pairId] ?? 'LOADING',
          },
        }));

        // Fetch 1m first so server-side Forex 5m/15m caches pre-populate without extra upstream requests
        const r1m = await fetchCandlesForPair({ pair, timeframe: '1m', limit: 1000 });
        if (r1m.source === 'ERROR' || r1m.candles.length === 0) {
          const hasExisting = Boolean(get().candlesByPair[pairId]?.['1m']?.length);
          set((state) => ({
            feedSourceByPair: {
              ...state.feedSourceByPair,
              [pairId]: hasExisting ? state.feedSourceByPair[pairId] : 'ERROR',
            },
            feedErrorByPair: {
              ...state.feedErrorByPair,
              [pairId]: r1m.error || `Network error: Unable to load live market data for ${pair.symbol}.`,
            },
            loadingPair: { ...state.loadingPair, [pairId]: false },
          }));
          get().recomputeAllSignals();
          return;
        }

        let candles5m: Candle[] = [];
        let candles15m: Candle[] = [];
        let real5sTail: Candle[] = [];
        const needRealSubMinute =
          pair.assetClass === 'CRYPTO' &&
          (pairId === get().selectedPairId ||
            get().timeframe === '5s' ||
            get().timeframe === '30s' ||
            get().settings.expiry === '5s' ||
            get().settings.expiry === '30s');

        // Background Forex pairs derive 5m/15m from 1m locally so server & upstream rate limits stay low;
        // selected pair fetches 5m/15m (hitting server pre-populated cache for 0ms response).
        if (pair.assetClass === 'FOREX' && pairId !== get().selectedPairId) {
          candles5m = aggregateCandles(r1m.candles, 300);
          candles15m = aggregateCandles(r1m.candles, 900);
        } else {
          const [r5m, r15m, r5s] = await Promise.all([
            fetchCandlesForPair({ pair, timeframe: '5m', limit: 1000 }),
            fetchCandlesForPair({ pair, timeframe: '15m', limit: 1000 }),
            needRealSubMinute
              ? fetchCandlesForPair({ pair, timeframe: '5s', limit: 240 })
              : Promise.resolve({ candles: [], source: r1m.source }),
          ]);
          candles5m = r5m.candles.length > 0 ? r5m.candles : aggregateCandles(r1m.candles, 300);
          candles15m = r15m.candles.length > 0 ? r15m.candles : aggregateCandles(r1m.candles, 900);
          if (r5s.candles.length >= 60) {
            real5sTail = r5s.candles;
          }
        }

        lastLoadedAtByPair[pairId] = Date.now();
        tickerFailStreakByPair[pairId] = 0;

        const baseDerived5s = deriveSubMinuteFrom1mCandles(r1m.candles, 5, pair, 1000);
        const derived5s =
          real5sTail.length >= 60
            ? [
                ...baseDerived5s.filter((b) => b.time < real5sTail[0].time),
                ...real5sTail,
              ].slice(-1000)
            : baseDerived5s;

        const baseDerived30s = deriveSubMinuteFrom1mCandles(r1m.candles, 30, pair, 1000);
        const real30sTail = real5sTail.length >= 60 ? aggregateCandles(real5sTail, 30) : [];
        const derived30s =
          real30sTail.length >= 10
            ? [
                ...baseDerived30s.filter((b) => b.time < real30sTail[0].time),
                ...real30sTail,
              ].slice(-1000)
            : baseDerived30s;

        const latest1mStart = r1m.candles[r1m.candles.length - 1].time;
        const preserveCutoff = real5sTail.length >= 60 ? real5sTail[real5sTail.length - 1].time - 5 : latest1mStart - 120;

        const mergeLiveSubBars = (derived: Candle[], existing?: Candle[]) => {
          if (!existing || existing.length === 0) return derived;
          const liveTail = existing.filter((b) => b.time >= preserveCutoff);
          if (liveTail.length === 0) return derived;
          const map = new Map<number, Candle>();
          for (const bar of derived) map.set(bar.time, bar);
          for (const bar of liveTail) map.set(bar.time, bar);
          return Array.from(map.values())
            .sort((a, b) => a.time - b.time)
            .slice(-1000);
        };

        set((state) => {
          const existingMtf = state.candlesByPair[pairId];
          const c5s = mergeLiveSubBars(derived5s, existingMtf?.['5s']);
          const c30s = mergeLiveSubBars(derived30s, existingMtf?.['30s']);
          const hasFreshTick = Date.now() - (lastTickAtByPair[pairId] ?? 0) < 15_000;
          const latestPrice =
            hasFreshTick && state.livePriceByPair[pairId]
              ? state.livePriceByPair[pairId]
              : r1m.candles[r1m.candles.length - 1].close;

          return {
            candlesByPair: {
              ...state.candlesByPair,
              [pairId]: {
                '5s': c5s,
                '30s': c30s,
                '1m': r1m.candles,
                '5m': candles5m.length > 0 ? candles5m : r1m.candles,
                '15m': candles15m.length > 0 ? candles15m : candles5m.length > 0 ? candles5m : r1m.candles,
              },
            },
            livePriceByPair: {
              ...state.livePriceByPair,
              [pairId]: latestPrice,
            },
            feedSourceByPair: {
              ...state.feedSourceByPair,
              [pairId]:
                r1m.source === 'BINANCE_REST' && state.binanceWsConnected ? 'BINANCE_WS' : r1m.source,
            },
            feedErrorByPair: {
              ...state.feedErrorByPair,
              [pairId]: null,
            },
            loadingPair: { ...state.loadingPair, [pairId]: false },
          };
        });

        get().recomputeAllSignals();
      },

      pollSelectedLiveFeed: async () => {
        if (pollInFlight) return;
        const { selectedPairId, binanceWsConnected, candlesByPair } = get();
        const pair = getPairById(selectedPairId);

        // If crypto WS is actively connected and we already have candles, skip redundant REST poll
        const hasCandles = Boolean(candlesByPair[selectedPairId]?.['1m']?.length);
        if (pair.assetClass === 'CRYPTO' && binanceWsConnected && hasCandles) {
          return;
        }

        pollInFlight = true;
        try {
          if (!hasCandles) {
            await get().loadPairData(selectedPairId);
            return;
          }

          const tick = await fetchLiveTickerForPair(pair);
          if (tick.price !== null) {
            tickerFailStreakByPair[pair.id] = 0;
            get().applyLivePriceTick(pair.id, tick.price, tick.timeSec, Date.now());
            set((state) => ({
              feedSourceByPair: { ...state.feedSourceByPair, [pair.id]: tick.source },
              feedErrorByPair: { ...state.feedErrorByPair, [pair.id]: null },
            }));
            if (get().engineRunning || get().activeExpiryWindow) {
              get().recomputeAllSignals();
            }
          } else {
            const streak = (tickerFailStreakByPair[pair.id] ?? 0) + 1;
            tickerFailStreakByPair[pair.id] = streak;
            if (streak >= 3) {
              set((state) => ({
                feedSourceByPair: { ...state.feedSourceByPair, [pair.id]: 'ERROR' },
                feedErrorByPair: {
                  ...state.feedErrorByPair,
                  [pair.id]: tick.error || `Network error: Unable to reach live feed for ${pair.symbol}.`,
                },
              }));
            }
          }
        } finally {
          pollInFlight = false;
        }
      },

      applyLivePriceTick: (pairId, price, timeSec = Math.floor(Date.now() / 1000), timeMs = Date.now()) => {
        const pair = getPairById(pairId);
        const rounded = Number(price.toFixed(pair.digits));
        lastTickAtByPair[pairId] = timeMs;
        set((state) => {
          const prevTicks = state.liveTicksByPair[pairId] ?? [];
          const nextTicks = [...prevTicks, { price: rounded, timeMs }].slice(-80);

          const existingMtf = state.candlesByPair[pairId];
          if (!existingMtf) {
            return {
              livePriceByPair: { ...state.livePriceByPair, [pairId]: rounded },
              liveTicksByPair: { ...state.liveTicksByPair, [pairId]: nextTicks },
            };
          }

          const updatedMtf: Partial<Record<Timeframe, Candle[]>> = {};
          for (const tf of ['5s', '30s', '1m', '5m', '15m'] as Timeframe[]) {
            const arr = existingMtf[tf];
            if (!arr || arr.length === 0) continue;
            const tfSec = timeframeSeconds(tf);
            const bucket = Math.floor(timeSec / tfSec) * tfSec;
            const last = arr[arr.length - 1];

            if (last.time === bucket) {
              const nextArr = [...arr];
              nextArr[nextArr.length - 1] = {
                ...last,
                high: Math.max(last.high, rounded),
                low: Math.min(last.low, rounded),
                close: rounded,
              };
              updatedMtf[tf] = nextArr;
            } else if (bucket > last.time) {
              const nextArr = [
                ...arr.slice(-999),
                {
                  time: bucket,
                  open: last.close,
                  high: Math.max(last.close, rounded),
                  low: Math.min(last.close, rounded),
                  close: rounded,
                  volume: 120,
                },
              ];
              updatedMtf[tf] = nextArr;
            } else {
              updatedMtf[tf] = arr;
            }
          }

          return {
            candlesByPair: {
              ...state.candlesByPair,
              [pairId]: updatedMtf,
            },
            livePriceByPair: {
              ...state.livePriceByPair,
              [pairId]: rounded,
            },
            liveTicksByPair: {
              ...state.liveTicksByPair,
              [pairId]: nextTicks,
            },
            feedSourceByPair: {
              ...state.feedSourceByPair,
              [pairId]:
                pair.assetClass === 'CRYPTO' && state.binanceWsConnected
                  ? 'BINANCE_WS'
                  : state.feedSourceByPair[pairId] ?? 'LIVE_FOREX',
            },
            feedErrorByPair: {
              ...state.feedErrorByPair,
              [pairId]: null,
            },
          };
        });
      },

      recomputeAllSignals: () => {
        const {
          candlesByPair,
          livePriceByPair,
          liveTicksByPair,
          timeframe,
          settings,
          backtestsByPair,
          lastAlertKey,
          signalHistory,
          activeExpiryWindow,
        } = get();

        const nowMs = Date.now();
        const signalsByPair: Record<string, SignalAnalysis> = {};
        const rankingInput: Array<{
          pair: (typeof TRADING_PAIRS)[number];
          candles: Candle[];
          signal: SignalAnalysis;
          backtestWinRate: number | null;
        }> = [];

        for (const pair of TRADING_PAIRS) {
          const mtf = candlesByPair[pair.id];
          if (!mtf || !mtf['1m'] || mtf['1m'].length === 0) continue;

          const recentMtf = {
            '5s': mtf['5s']?.slice(-720),
            '30s': mtf['30s']?.slice(-360),
            '1m': mtf['1m']?.slice(-280),
            '5m': mtf['5m']?.slice(-280),
            '15m': mtf['15m']?.slice(-280),
          };
          const signal = analyzeMarketSignal({
            pair,
            timeframe,
            mtfCandles: recentMtf,
            riskLevel: settings.riskLevel,
            params: settings.indicatorParams,
            nowMs,
            recentTicks: liveTicksByPair[pair.id] ?? [],
          });
          signalsByPair[pair.id] = signal;
          const candles = mtf[timeframe] ?? mtf['1m'] ?? [];
          const bt = backtestsByPair[pair.id];
          rankingInput.push({
            pair,
            candles,
            signal,
            backtestWinRate: bt ? bt.winRate : null,
          });
        }

        const watchedSet = new Set(get().watchedPairIds);
        const rankings = rankPairs(
          rankingInput.filter((item) => watchedSet.size === 0 || watchedSet.has(item.pair.id))
        );

        let nextHistory = signalHistory;
        let nextExpiryWindow = activeExpiryWindow;
        let nextCompletedTrade = get().lastCompletedTrade;
        let nextEngineRunning = get().engineRunning;
        let nextBotPhase = get().botPhase;
        let nextAnalysisProgress = get().analysisProgress;
        let nextActiveBotTradeSignal = get().activeBotTradeSignal;

        // Settle active expiry against exact live spot price and return bot to IDLE
        if (nextExpiryWindow && nowMs >= nextExpiryWindow.endsAtMs) {
          const winPair = getPairById(nextExpiryWindow.pairId);
          const settleTf = expiryToAnalysisTimeframe(nextExpiryWindow.expiry, timeframe);
          const winCandles =
            candlesByPair[nextExpiryWindow.pairId]?.[settleTf] ??
            candlesByPair[nextExpiryWindow.pairId]?.['1m'] ??
            [];
          const rawExit =
            livePriceByPair[nextExpiryWindow.pairId] ??
            (winCandles.length > 0 ? winCandles[winCandles.length - 1].close : nextExpiryWindow.entryPrice);
          const exitPrice = Number(rawExit.toFixed(winPair.digits));

          let outcome: 'WIN' | 'LOSS' | 'TIE' = 'TIE';
          if (nextExpiryWindow.direction === 'UP') {
            if (exitPrice > nextExpiryWindow.entryPrice) outcome = 'WIN';
            else if (exitPrice < nextExpiryWindow.entryPrice) outcome = 'LOSS';
            else outcome = 'WIN'; // Binary options standard: equal close on CALL resolves as WIN
          } else {
            if (exitPrice < nextExpiryWindow.entryPrice) outcome = 'WIN';
            else if (exitPrice > nextExpiryWindow.entryPrice) outcome = 'LOSS';
            else outcome = 'WIN'; // Binary options standard: equal close on PUT resolves as WIN
          }

          nextHistory = nextHistory.map((item) =>
            item.id === nextExpiryWindow!.signalId ? { ...item, outcome, exitPrice } : item
          );

          nextCompletedTrade = {
            signalId: nextExpiryWindow.signalId,
            symbol: nextExpiryWindow.symbol,
            direction: nextExpiryWindow.direction,
            expiry: nextExpiryWindow.expiry,
            entryPrice: nextExpiryWindow.entryPrice,
            exitPrice,
            outcome,
            resolvedAtMs: nowMs,
          };

          nextExpiryWindow = null;
          nextEngineRunning = false;
          nextBotPhase = 'IDLE';
          nextAnalysisProgress = 0;
          nextActiveBotTradeSignal = null;
        }

        set({
          signalsByPair,
          rankings,
          lastAlertKey,
          signalHistory: nextHistory,
          activeExpiryWindow: nextExpiryWindow,
          lastCompletedTrade: nextCompletedTrade,
          engineRunning: nextEngineRunning,
          botPhase: nextBotPhase,
          analysisProgress: nextAnalysisProgress,
          activeBotTradeSignal: nextActiveBotTradeSignal,
        });
      },

      runBacktestForPair: (pairId) => {
        const pair = getPairById(pairId);
        const { timeframe, candlesByPair, settings } = get();
        const candles = candlesByPair[pairId]?.[timeframe] ?? candlesByPair[pairId]?.['1m'] ?? [];
        const result = runStrategyBacktest({
          pair,
          timeframe,
          candles,
          riskLevel: settings.riskLevel,
          params: settings.indicatorParams,
          stepBars: 1,
        });
        set((state) => ({
          backtestsByPair: { ...state.backtestsByPair, [pairId]: result },
        }));
        get().recomputeAllSignals();
        return result;
      },

      runBacktestAll: async () => {
        const { timeframe, candlesByPair, settings } = get();
        for (const pair of TRADING_PAIRS) {
          const candles = candlesByPair[pair.id]?.[timeframe] ?? candlesByPair[pair.id]?.['1m'] ?? [];
          const result = runStrategyBacktest({
            pair,
            timeframe,
            candles,
            riskLevel: settings.riskLevel,
            params: settings.indicatorParams,
            stepBars: 4,
          });
          set((state) => ({
            backtestsByPair: { ...state.backtestsByPair, [pair.id]: result },
          }));
          await new Promise((resolve) => setTimeout(resolve, 16));
        }
        get().recomputeAllSignals();
      },

      requestAiExplanation: async () => {
        const { selectedPairId, signalsByPair, settings } = get();
        const signal = signalsByPair[selectedPairId];
        if (!signal) return;
        const key = `${signal.pairId}:${signal.timeframe}:${signal.direction}:${signal.strength}:${settings.language}`;

        set({ aiExplanation: { key, text: null, loading: true, error: null } });
        try {
          const res = await fetch('/api/explain-signal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              symbol: signal.symbol,
              timeframe: signal.timeframe,
              direction: signal.direction,
              strength: signal.strength,
              categories: signal.categories,
              suggestedExpiry: signal.suggestedExpiry,
              structure: signal.structure,
              patterns: signal.patterns,
              indicators: signal.indicators,
              reasons: signal.reasons,
              language: settings.language,
            }),
          });
          const data = (await res.json()) as { explanation?: string; error?: string };
          if (!res.ok || !data.explanation) {
            set({
              aiExplanation: {
                key,
                text: null,
                loading: false,
                error: data.error || 'AI explanation unavailable.',
              },
            });
            return;
          }
          set({
            aiExplanation: {
              key,
              text: data.explanation,
              loading: false,
              error: null,
            },
          });
        } catch (err) {
          set({
            aiExplanation: {
              key,
              text: null,
              loading: false,
              error: err instanceof Error ? err.message : 'Failed to request explanation.',
            },
          });
        }
      },

      updateSignalOutcome: (signalId, outcome) => {
        const entry = get().signalHistory.find((s) => s.id === signalId);
        if (!entry) return;
        const { settings } = get();
        const stake = Number(((settings.risk.accountBalance * settings.risk.riskPctPerTrade) / 100).toFixed(2));

        set((state) => ({
          signalHistory: state.signalHistory.map((s) => (s.id === signalId ? { ...s, outcome } : s)),
        }));

        if (outcome !== 'TIE' && !get().journal.some((j) => j.signalId === signalId)) {
          get().logJournalTrade({
            signalId,
            pairId: entry.pairId,
            symbol: entry.symbol,
            direction: entry.direction,
            expiry: entry.expiry,
            stake,
            payoutRate: settings.indicatorParams.payoutRate,
            outcome,
            strength: entry.strength,
            notes: `${entry.marketMode} · ${entry.broker} (${entry.timeframe})`,
          });
        }
      },

      clearSignalHistory: () => set({ signalHistory: [] }),

      logJournalTrade: (trade) =>
        set((state) => {
          const pnl =
            trade.outcome === 'WIN'
              ? Number((trade.stake * trade.payoutRate).toFixed(2))
              : Number((-trade.stake).toFixed(2));
          const entry: JournalTrade = {
            ...trade,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
            dateKey: getTodayDateKey(),
            pnl,
          };
          return {
            journal: [entry, ...state.journal],
          };
        }),

      deleteJournalTrade: (id) =>
        set((state) => ({
          journal: state.journal.filter((t) => t.id !== id),
        })),

      clearJournal: () => set({ journal: [] }),
    }),
    {
      name: 'ahsan-fx-store-v1',
      partialize: (state) => ({
        selectedPairId: state.selectedPairId,
        timeframe: state.timeframe,
        watchedPairIds: state.watchedPairIds,
        overlays: state.overlays,
        settings: { ...state.settings, language: 'en', demoMode: false, twelveDataApiKey: '' },
        signalHistory: state.signalHistory,
        journal: state.journal,
      }),
    }
  )
);
