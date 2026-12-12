import { create } from 'zustand';
import {
  CORE_PAIRS,
  DEFAULT_RISK_SETTINGS,
  createCustomPairDefinition,
  expiryToMinutes,
  getPairDefinition,
} from '../engine/constants';
import { computePairLiveAccuracy, resolvePendingSignalsWithCandles } from '../engine/liveTracker';
import { playSignalChime, sendBrowserSignalNotification } from '../services/alerts';
import { connectLiveKlineStream, fetchExchangeCandles } from '../services/marketFeed';
import { analysisWorker } from '../services/workerClient';
import {
  BrokerOption,
  Candle,
  ChartOverlays,
  ExpiryOption,
  FeedSource,
  JournalTrade,
  LiveSignalRecord,
  MarketMode,
  PairDefinition,
  PairValidationReport,
  RiskPreset,
  RiskSettings,
  SignalResult,
  Timeframe,
} from '../types/trading';

export type ActiveTab = 'terminal' | 'scanner' | 'validation' | 'risk';

const STORAGE_KEY = 'signaldesk-ai-state-v1';

interface PersistedState {
  marketMode: MarketMode;
  broker: BrokerOption;
  selectedPairId: string;
  customPairs: PairDefinition[];
  chartTimeframe: Timeframe;
  expiry: ExpiryOption;
  riskPreset: RiskPreset;
  riskSettings: RiskSettings;
  overlays: ChartOverlays;
  audioAlerts: boolean;
  browserNotifications: boolean;
  liveSignals: LiveSignalRecord[];
  journal: JournalTrade[];
}

function loadPersisted(): Partial<PersistedState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<PersistedState>;
  } catch {
    return {};
  }
}

function savePersisted(state: PersistedState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function mergeCandle(existing: Candle[], incoming: Candle): Candle[] {
  if (existing.length === 0) return [incoming];
  const last = existing[existing.length - 1];
  if (incoming.time === last.time) {
    const copy = existing.slice();
    copy[copy.length - 1] = incoming;
    return copy;
  }
  if (incoming.time > last.time) {
    return [...existing, incoming].slice(-1000);
  }
  return existing;
}

const persisted = loadPersisted();

export interface SignalDeskState {
  activeTab: ActiveTab;
  engineRunning: boolean;
  marketMode: MarketMode;
  broker: BrokerOption;
  selectedPairId: string;
  customPairs: PairDefinition[];
  chartTimeframe: Timeframe;
  expiry: ExpiryOption;
  riskPreset: RiskPreset;
  riskSettings: RiskSettings;
  overlays: ChartOverlays;
  audioAlerts: boolean;
  browserNotifications: boolean;

  candlesByPair: Record<string, Partial<Record<Timeframe, Candle[]>>>;
  feedSourceByPair: Record<string, FeedSource>;
  feedErrorByPair: Record<string, string | null>;
  loadingPair: Record<string, boolean>;

  validationByPair: Record<string, PairValidationReport>;
  signalsByPair: Record<string, SignalResult>;
  lockedSignalByPair: Record<string, SignalResult | null>;
  scannerLoading: boolean;
  scannerProgress: { done: number; total: number };
  lastRetrainAt: number | null;

  liveSignals: LiveSignalRecord[];
  journal: JournalTrade[];

  setActiveTab: (tab: ActiveTab) => void;
  setMarketMode: (mode: MarketMode) => void;
  setBroker: (broker: BrokerOption) => void;
  selectPair: (pairId: string) => void;
  addCustomPair: (symbol: string) => Promise<{ ok: boolean; error?: string; pairId?: string }>;
  setChartTimeframe: (tf: Timeframe) => void;
  setExpiry: (exp: ExpiryOption) => void;
  setRiskPreset: (preset: RiskPreset) => void;
  updateRiskSettings: (partial: Partial<RiskSettings>) => void;
  toggleOverlay: (key: keyof ChartOverlays) => void;
  setAudioAlerts: (enabled: boolean) => void;
  setBrowserNotifications: (enabled: boolean) => void;
  toggleEngine: () => void;

  loadPairData: (pairId: string, forceRetrain?: boolean) => Promise<void>;
  recomputeSignalForPair: (pairId: string, forceRetrain?: boolean) => Promise<void>;
  runScannerSweep: (forceRetrain?: boolean) => Promise<void>;
  retrainAllHourly: () => Promise<void>;
  processCountdownTick: (secondsTo1mClose: number) => void;
  startLiveSocketForSelected: () => () => void;

  logJournalTrade: (trade: Omit<JournalTrade, 'id' | 'createdAt'>) => void;
  clearPairPauseSignals: (pairId: string) => void;
  clearJournal: () => void;
  clearLiveSignals: () => void;
}

const syncPersist = (get: () => SignalDeskState) => {
  const s = get();
  savePersisted({
    marketMode: s.marketMode,
    broker: s.broker,
    selectedPairId: s.selectedPairId,
    customPairs: s.customPairs,
    chartTimeframe: s.chartTimeframe,
    expiry: s.expiry,
    riskPreset: s.riskPreset,
    riskSettings: s.riskSettings,
    overlays: s.overlays,
    audioAlerts: s.audioAlerts,
    browserNotifications: s.browserNotifications,
    liveSignals: s.liveSignals,
    journal: s.journal,
  });
};

export const useSignalDeskStore = create<SignalDeskState>((set, get) => ({
  activeTab: 'terminal',
  engineRunning: true,
  marketMode: persisted.marketMode ?? 'LIVE',
  broker: persisted.broker ?? 'Quotex',
  selectedPairId: persisted.selectedPairId ?? 'BTCUSDT',
  customPairs: persisted.customPairs ?? [],
  chartTimeframe: persisted.chartTimeframe ?? '1m',
  expiry: persisted.expiry ?? '2m',
  riskPreset: persisted.riskPreset ?? 'MODERATE',
  riskSettings: persisted.riskSettings ?? DEFAULT_RISK_SETTINGS,
  overlays: persisted.overlays ?? {
    ema9: true,
    ema21: true,
    ema50: true,
    ema200: false,
    bb: true,
    vwap: true,
    sr: true,
  },
  audioAlerts: persisted.audioAlerts ?? true,
  browserNotifications: persisted.browserNotifications ?? false,

  candlesByPair: {},
  feedSourceByPair: {},
  feedErrorByPair: {},
  loadingPair: {},
  validationByPair: {},
  signalsByPair: {},
  lockedSignalByPair: {},
  scannerLoading: false,
  scannerProgress: { done: 0, total: 0 },
  lastRetrainAt: null,
  liveSignals: persisted.liveSignals ?? [],
  journal: persisted.journal ?? [],

  setActiveTab: (activeTab) => set({ activeTab }),

  setMarketMode: (marketMode) => {
    set({ marketMode });
    syncPersist(get);
  },

  setBroker: (broker) => {
    set({ broker });
    syncPersist(get);
  },

  selectPair: (pairId) => {
    const clean = pairId.toUpperCase().replace(/[^A-Z0-9]/g, '');
    set({ selectedPairId: clean });
    syncPersist(get);
    void get().loadPairData(clean);
  },

  addCustomPair: async (rawSymbol) => {
    const clean = rawSymbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean || clean.length < 5) {
      return { ok: false, error: 'Enter a valid symbol such as AVAXUSDT or LINKUSDT.' };
    }
    const symbol = clean.endsWith('USDT') ? clean : `${clean}USDT`;

    try {
      const check = await fetchExchangeCandles(symbol, '1m', 120);
      const lastPrice = check.candles[check.candles.length - 1]?.close;
      const def = createCustomPairDefinition(symbol, lastPrice);
      set((state) => {
        const exists =
          CORE_PAIRS.some((p) => p.id === def.id) || state.customPairs.some((p) => p.id === def.id);
        return {
          customPairs: exists ? state.customPairs : [...state.customPairs, def],
          selectedPairId: def.id,
        };
      });
      syncPersist(get);
      await get().loadPairData(def.id, true);
      return { ok: true, pairId: def.id };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : `Symbol ${symbol} not found on public exchanges.`,
      };
    }
  },

  setChartTimeframe: (chartTimeframe) => {
    set({ chartTimeframe });
    syncPersist(get);
  },

  setExpiry: (expiry) => {
    set({ expiry });
    syncPersist(get);
    const pairId = get().selectedPairId;
    void get().recomputeSignalForPair(pairId, true);
  },

  setRiskPreset: (riskPreset) => {
    set({ riskPreset });
    syncPersist(get);
    void get().recomputeSignalForPair(get().selectedPairId, false);
  },

  updateRiskSettings: (partial) => {
    set((state) => ({
      riskSettings: {
        ...state.riskSettings,
        ...partial,
        riskPctPerTrade: Math.min(3, Math.max(0.5, partial.riskPctPerTrade ?? state.riskSettings.riskPctPerTrade)),
      },
    }));
    syncPersist(get);
  },

  toggleOverlay: (key) => {
    set((state) => ({
      overlays: { ...state.overlays, [key]: !state.overlays[key] },
    }));
    syncPersist(get);
  },

  setAudioAlerts: (audioAlerts) => {
    set({ audioAlerts });
    syncPersist(get);
  },

  setBrowserNotifications: (browserNotifications) => {
    set({ browserNotifications });
    syncPersist(get);
  },

  toggleEngine: () => {
    set((state) => ({ engineRunning: !state.engineRunning }));
  },

  loadPairData: async (pairId, forceRetrain = false) => {
    const state = get();
    const pair = getPairDefinition(pairId, state.customPairs);

    set((s) => ({
      loadingPair: { ...s.loadingPair, [pair.id]: true },
      feedErrorByPair: { ...s.feedErrorByPair, [pair.id]: null },
      feedSourceByPair: { ...s.feedSourceByPair, [pair.id]: s.feedSourceByPair[pair.id] ?? 'LOADING' },
    }));

    try {
      const [res1m, res5m, res15m] = await Promise.all([
        fetchExchangeCandles(pair.binanceSymbol, '1m', 1000),
        fetchExchangeCandles(pair.binanceSymbol, '5m', 400),
        fetchExchangeCandles(pair.binanceSymbol, '15m', 250),
      ]);

      set((s) => ({
        candlesByPair: {
          ...s.candlesByPair,
          [pair.id]: {
            '1m': res1m.candles,
            '5m': res5m.candles,
            '15m': res15m.candles,
          },
        },
        feedSourceByPair: { ...s.feedSourceByPair, [pair.id]: res1m.source },
        feedErrorByPair: { ...s.feedErrorByPair, [pair.id]: null },
        loadingPair: { ...s.loadingPair, [pair.id]: false },
      }));

      await get().recomputeSignalForPair(pair.id, forceRetrain);
    } catch (err) {
      set((s) => ({
        loadingPair: { ...s.loadingPair, [pair.id]: false },
        feedSourceByPair: { ...s.feedSourceByPair, [pair.id]: 'ERROR' },
        feedErrorByPair: {
          ...s.feedErrorByPair,
          [pair.id]: err instanceof Error ? err.message : 'Unable to fetch live market candles.',
        },
      }));
    }
  },

  recomputeSignalForPair: async (pairId, forceRetrain = false) => {
    const state = get();
    const pair = getPairDefinition(pairId, state.customPairs);
    const bag = state.candlesByPair[pair.id];
    const candles1m = bag?.['1m'] ?? [];
    const candles5m = bag?.['5m'] ?? [];
    const candles15m = bag?.['15m'] ?? [];
    if (candles1m.length < 80) return;

    const liveAcc = computePairLiveAccuracy(state.liveSignals, pair.id);
    const expiryMinutes = expiryToMinutes(state.expiry);

    const { report, signal } = await analysisWorker.runValidationAndAnalyze(
      {
        pairId: pair.id,
        symbol: pair.symbol,
        candles1m,
        candles5m,
        candles15m,
        expiryMinutes,
        riskPreset: state.riskPreset,
        liveWinRate30: liveAcc.last30WinRate,
        pairPaused: liveAcc.isAutoPaused,
        forceRetrain,
      },
      forceRetrain || !state.validationByPair[pair.id] ? 'VALIDATE_AND_ANALYZE' : 'ANALYZE_ONLY'
    );

    set((s) => {
      const nextReports = report ? { ...s.validationByPair, [pair.id]: report } : s.validationByPair;
      const nextSignals = signal ? { ...s.signalsByPair, [pair.id]: signal } : s.signalsByPair;
      return {
        validationByPair: nextReports,
        signalsByPair: nextSignals,
        lastRetrainAt: report ? report.computedAt : s.lastRetrainAt,
      };
    });
  },

  runScannerSweep: async (forceRetrain = false) => {
    const state = get();
    const allPairs = [...CORE_PAIRS, ...state.customPairs];
    set({ scannerLoading: true, scannerProgress: { done: 0, total: allPairs.length } });

    for (let i = 0; i < allPairs.length; i++) {
      const pair = allPairs[i];
      try {
        await get().loadPairData(pair.id, forceRetrain);
      } catch {
        // loadPairData records feedErrorByPair cleanly
      }
      set({ scannerProgress: { done: i + 1, total: allPairs.length } });
    }

    set({ scannerLoading: false });
  },

  retrainAllHourly: async () => {
    await get().runScannerSweep(true);
  },

  processCountdownTick: (secondsTo1mClose) => {
    const state = get();

    // 1. Auto-resolve pending live signals when expiry candle closes
    const resolved = resolvePendingSignalsWithCandles(state.liveSignals, state.candlesByPair);
    if (resolved.changed) {
      set({ liveSignals: resolved.updated });
      syncPersist(get);
    }

    if (!state.engineRunning) return;

    // 2. Check daily loss limit / max trades lock
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const todayTrades = state.journal.filter((t) => t.createdAt >= startOfDay.getTime());
    const todayPnl = todayTrades.reduce((sum, t) => sum + t.pnl, 0);
    const maxLossDollars = (state.riskSettings.accountBalance * state.riskSettings.dailyLossLimitPct) / 100;
    const riskLocked =
      todayTrades.length >= state.riskSettings.maxTradesPerDay || todayPnl <= -maxLossDollars;

    if (riskLocked) return;

    const pairId = state.selectedPairId;
    const latestSig = state.signalsByPair[pairId];
    if (!latestSig) return;

    const currentLocked = state.lockedSignalByPair[pairId];

    // Release previous candle lock once the new candle starts (secondsTo1mClose > 55)
    if (currentLocked && currentLocked.candleTime !== latestSig.candleTime && secondsTo1mClose > 45) {
      set((s) => ({
        lockedSignalByPair: { ...s.lockedSignalByPair, [pairId]: null },
      }));
    }

    // Signal fires ONLY in the last 10–15 seconds before candle close (no repainting).
    // Once issued for a candleTime, it NEVER changes or disappears during that candle!
    const inEntryWindow = secondsTo1mClose <= 15 && secondsTo1mClose >= 1;
    if (!inEntryWindow) return;

    const activeLock = get().lockedSignalByPair[pairId];
    if (activeLock && activeLock.candleTime === latestSig.candleTime) {
      return; // Already locked for this candle — immutable!
    }

    const lockedCopy: SignalResult = {
      ...latestSig,
      locked: true,
      lockedAt: Date.now(),
    };

    set((s) => ({
      lockedSignalByPair: { ...s.lockedSignalByPair, [pairId]: lockedCopy },
    }));

    if (lockedCopy.direction === 'UP' || lockedCopy.direction === 'DOWN') {
      const expiryMinutes = expiryToMinutes(state.expiry);
      const alreadyLogged = state.liveSignals.some(
        (r) => r.pairId === pairId && r.candleTime === lockedCopy.candleTime
      );

      if (!alreadyLogged) {
        const record: LiveSignalRecord = {
          id: `${pairId}-${lockedCopy.candleTime}-${Date.now()}`,
          pairId,
          symbol: lockedCopy.symbol,
          direction: lockedCopy.direction,
          strength: lockedCopy.strength,
          entryPrice: lockedCopy.entryPrice,
          candleTime: lockedCopy.candleTime,
          issuedAt: Date.now(),
          expiryMinutes,
          resolveAt: lockedCopy.candleTime + 60 + expiryMinutes * 60,
          regime: lockedCopy.regime,
          hourUtc: new Date(lockedCopy.candleTime * 1000).getUTCHours(),
          mlProbUp: lockedCopy.mlPrediction.probUp,
          oosWinRate: lockedCopy.oosWinRate,
          broker: state.broker,
          marketMode: state.marketMode,
          explanation: lockedCopy.localExplanation,
          reasons: lockedCopy.reasons,
          status: 'PENDING',
        };

        set((s) => ({
          liveSignals: [record, ...s.liveSignals].slice(0, 300),
        }));
        syncPersist(get);
      }

      if (state.audioAlerts) {
        playSignalChime(lockedCopy.direction);
      }
      if (state.browserNotifications) {
        const pair = getPairDefinition(pairId, state.customPairs);
        sendBrowserSignalNotification({
          symbol: lockedCopy.symbol,
          direction: lockedCopy.direction,
          strength: lockedCopy.strength,
          expiry: state.expiry,
          entryPrice: lockedCopy.entryPrice.toFixed(pair.digits),
        });
      }
    }
  },

  startLiveSocketForSelected: () => {
    const state = get();
    const pair = getPairDefinition(state.selectedPairId, state.customPairs);
    let lastRecomputedTime = 0;

    return connectLiveKlineStream({
      symbol: pair.binanceSymbol,
      onStatus: (source, errorMsg) => {
        set((s) => ({
          feedSourceByPair: { ...s.feedSourceByPair, [pair.id]: source },
          feedErrorByPair: {
            ...s.feedErrorByPair,
            [pair.id]: source === 'ERROR' ? errorMsg ?? 'Exchange stream error' : null,
          },
        }));
      },
      onCandle: (candle, isClosed, source) => {
        set((s) => {
          const prev1m = s.candlesByPair[pair.id]?.['1m'] ?? [];
          const next1m = mergeCandle(prev1m, candle);
          return {
            candlesByPair: {
              ...s.candlesByPair,
              [pair.id]: {
                ...s.candlesByPair[pair.id],
                '1m': next1m,
              },
            },
            feedSourceByPair: { ...s.feedSourceByPair, [pair.id]: source },
            feedErrorByPair: { ...s.feedErrorByPair, [pair.id]: null },
          };
        });

        const now = Date.now();
        if (isClosed || now - lastRecomputedTime > 3500) {
          lastRecomputedTime = now;
          void get().recomputeSignalForPair(pair.id, false);
        }
      },
    });
  },

  logJournalTrade: (trade) => {
    const newItem: JournalTrade = {
      ...trade,
      id: `trade-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
    };
    set((s) => ({
      journal: [newItem, ...s.journal].slice(0, 500),
    }));
    syncPersist(get);
  },

  clearPairPauseSignals: (pairId) => {
    set((s) => ({
      liveSignals: s.liveSignals.filter((r) => r.pairId !== pairId),
    }));
    syncPersist(get);
    void get().recomputeSignalForPair(pairId, false);
  },

  clearJournal: () => {
    set({ journal: [] });
    syncPersist(get);
  },

  clearLiveSignals: () => {
    set({ liveSignals: [] });
    syncPersist(get);
    void get().recomputeSignalForPair(get().selectedPairId, false);
  },
}));
