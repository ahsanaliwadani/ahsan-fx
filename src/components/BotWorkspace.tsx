import React from 'react';
import { motion } from 'framer-motion';
import {
  AlertOctagon,
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  Clock,
  Info,
  Play,
  RotateCw,
  ShieldAlert,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import { getPairById } from '../engine/constants';
import { timeframeSeconds } from '../services/demoFeed';
import { expiryOptionToSeconds, getTodayDateKey, useAnalyzerStore } from '../store/useAnalyzerStore';
import { Candle } from '../types/trading';
import { BrokerIcon, PairIcon } from './AssetIcons';
import { SetupControlBar } from './SetupControlBar';

const InstrumentBezelSvg: React.FC<{
  size?: number;
  value: number;
  max: number;
  color: string;
}> = ({ size = 240, value, max, color }) => {
  const cx = size / 2;
  const cy = size / 2;
  const rProgress = size / 2 - 14;
  const circ = 2 * Math.PI * rProgress;
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const dashOffset = circ * (1 - pct);

  const ticks = Array.from({ length: 60 }, (_, idx) => {
    const angle = (idx * 6 - 90) * (Math.PI / 180);
    const isMajor = idx % 5 === 0;
    const rOuter = size / 2 - 2;
    const rInner = isMajor ? size / 2 - 9 : size / 2 - 6;
    return {
      x1: cx + Math.cos(angle) * rInner,
      y1: cy + Math.sin(angle) * rInner,
      x2: cx + Math.cos(angle) * rOuter,
      y2: cy + Math.sin(angle) * rOuter,
      isMajor,
    };
  });

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="absolute inset-0 pointer-events-none"
      aria-hidden="true"
    >
      {/* 60-Tick Precision Instrument Perimeter */}
      {ticks.map((tk, i) => (
        <line
          key={i}
          x1={tk.x1}
          y1={tk.y1}
          x2={tk.x2}
          y2={tk.y2}
          stroke={tk.isMajor ? '#475569' : '#1E293B'}
          strokeWidth={tk.isMajor ? 1.5 : 1}
          strokeLinecap="round"
        />
      ))}

      {/* Progress Track & Active Arc */}
      <g className="-rotate-90 origin-center">
        <circle cx={cx} cy={cy} r={rProgress} stroke="#172033" strokeWidth="6" fill="none" />
        <motion.circle
          cx={cx}
          cy={cy}
          r={rProgress}
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
          strokeDasharray={circ}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        />
      </g>
    </svg>
  );
};

const LiveTrendSparklineSvg: React.FC<{ candles: Candle[] }> = ({ candles }) => {
  const slice = candles.slice(-42);
  if (slice.length < 3) return null;

  const closes = slice.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const w = 180;
  const h = 42;

  const points = closes.map((val, i) => {
    const x = (i / (closes.length - 1)) * w;
    const y = h - 4 - ((val - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${points.join(' L ')}`;
  const areaPath = `${linePath} L ${w},${h} L 0,${h} Z`;
  const isUp = closes[closes.length - 1] >= closes[0];
  const strokeColor = isUp ? '#22C55E' : '#EF4444';
  const lastCoords = points[points.length - 1].split(',');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id="afxSparkGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill="url(#afxSparkGrad)" />
      <path d={linePath} stroke={strokeColor} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={Number(lastCoords[0])} cy={Number(lastCoords[1])} r="2.8" fill={strokeColor} />
    </svg>
  );
};

export const BotWorkspace: React.FC<{ secondsToClose: number; nowMs: number }> = ({
  secondsToClose,
  nowMs,
}) => {
  const selectedPairId = useAnalyzerStore((s) => s.selectedPairId);
  const engineRunning = useAnalyzerStore((s) => s.engineRunning);
  const botPhase = useAnalyzerStore((s) => s.botPhase);
  const analysisProgress = useAnalyzerStore((s) => s.analysisProgress);
  const activeBotTradeSignal = useAnalyzerStore((s) => s.activeBotTradeSignal);
  const startBotAnalysis = useAnalyzerStore((s) => s.startBotAnalysis);
  const stopBot = useAnalyzerStore((s) => s.stopBot);
  const analyzeBestPair = useAnalyzerStore((s) => s.analyzeBestPair);
  const timeframe = useAnalyzerStore((s) => s.timeframe);
  const candlesByPair = useAnalyzerStore((s) => s.candlesByPair);
  const signalsByPair = useAnalyzerStore((s) => s.signalsByPair);
  const rankings = useAnalyzerStore((s) => s.rankings);
  const settings = useAnalyzerStore((s) => s.settings);
  const journal = useAnalyzerStore((s) => s.journal);
  const signalHistory = useAnalyzerStore((s) => s.signalHistory);
  const activeExpiryWindow = useAnalyzerStore((s) => s.activeExpiryWindow);
  const lastCompletedTrade = useAnalyzerStore((s) => s.lastCompletedTrade);
  const triggerBotTradeTimer = useAnalyzerStore((s) => s.triggerBotTradeTimer);
  const updateSignalOutcome = useAnalyzerStore((s) => s.updateSignalOutcome);
  const clearSignalHistory = useAnalyzerStore((s) => s.clearSignalHistory);
  const feedErrorByPair = useAnalyzerStore((s) => s.feedErrorByPair);
  const loadingPair = useAnalyzerStore((s) => s.loadingPair);
  const livePriceByPair = useAnalyzerStore((s) => s.livePriceByPair);
  const loadPairData = useAnalyzerStore((s) => s.loadPairData);

  const pair = getPairById(selectedPairId);
  const liveSignal = signalsByPair[selectedPairId];
  const displaySignal =
    botPhase === 'RESULT' && activeBotTradeSignal ? activeBotTradeSignal : liveSignal;
  const pairCandles = candlesByPair[selectedPairId]?.[timeframe] ?? candlesByPair[selectedPairId]?.['1m'] ?? [];
  const feedError = feedErrorByPair[selectedPairId];
  const isPairLoading = Boolean(loadingPair[selectedPairId]);

  const today = getTodayDateKey();
  const todayTrades = journal.filter((tr) => tr.dateKey === today);
  const todayPnl = todayTrades.reduce((acc, tr) => acc + tr.pnl, 0);
  const maxLossAmount = (settings.risk.accountBalance * settings.risk.dailyLossLimitPct) / 100;
  const isLocked =
    todayTrades.length >= settings.risk.maxTradesPerDay || todayPnl <= -Math.abs(maxLossAmount);

  const suggestedStake = Number(
    ((settings.risk.accountBalance * settings.risk.riskPctPerTrade) / 100).toFixed(2)
  );

  const selectedExpirySec = expiryOptionToSeconds(settings.expiry);
  const activeExpiryRemainingSec =
    activeExpiryWindow && activeExpiryWindow.endsAtMs > nowMs
      ? Math.max(0, Math.ceil((activeExpiryWindow.endsAtMs - nowMs) / 1000))
      : 0;
  const activeExpiryTotalSec = activeExpiryWindow
    ? Math.max(1, Math.round((activeExpiryWindow.endsAtMs - activeExpiryWindow.startedAtMs) / 1000))
    : selectedExpirySec;

  const bestActivePair = rankings.find((r) => r.direction !== 'NO TRADE') ?? rankings[0] ?? null;

  const settledSignals = signalHistory.filter((s) => s.outcome === 'WIN' || s.outcome === 'LOSS');
  const sessionWins = settledSignals.filter((s) => s.outcome === 'WIN').length;
  const sessionLosses = settledSignals.filter((s) => s.outcome === 'LOSS').length;
  const sessionWinRate =
    settledSignals.length > 0 ? ((sessionWins / settledSignals.length) * 100).toFixed(1) : '--';

  if (!liveSignal || !displaySignal) {
    return (
      <div className="space-y-4">
        <SetupControlBar />
        {feedError && !isPairLoading ? (
          <div className="bg-red-950/45 border border-red-500/40 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertOctagon className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-[#EF4444]">Network Error — Live Market Feed Unavailable</p>
                <p className="text-xs text-slate-300 mt-0.5">{feedError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadPairData(selectedPairId)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs font-semibold text-red-200 cursor-pointer transition-colors"
            >
              Retry Connection
            </button>
          </div>
        ) : (
          <div className="h-96 rounded-2xl bg-[#0B1221] border border-slate-800 animate-pulse" />
        )}
      </div>
    );
  }

  const isIdle = !engineRunning || botPhase === 'IDLE';
  const isAnalyzing = engineRunning && botPhase === 'ANALYZING';
  const isResult = engineRunning && botPhase === 'RESULT';

  const effectiveDirection = isIdle
    ? 'IDLE'
    : isAnalyzing
      ? 'ANALYZING'
      : isLocked
        ? 'LOCKED'
        : displaySignal.direction;

  const currentLivePrice = livePriceByPair[selectedPairId] ?? liveSignal.entryPrice;
  const liveAhead =
    activeExpiryWindow && activeExpiryRemainingSec > 0
      ? (activeExpiryWindow.direction === 'UP' && currentLivePrice > activeExpiryWindow.entryPrice) ||
        (activeExpiryWindow.direction === 'DOWN' && currentLivePrice < activeExpiryWindow.entryPrice)
      : false;

  const formatTimer = (sec: number) =>
    sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec}s`;

  const tfTotalSec = timeframeSeconds(timeframe);

  const analysisSteps = [
    { label: 'Feed & News Check', done: analysisProgress >= 20 },
    { label: 'EMA Trend & Structure', done: analysisProgress >= 48 },
    { label: 'Momentum & Volatility', done: analysisProgress >= 75 },
    { label: 'MTF Confluence', done: analysisProgress >= 95 },
  ];

  const dialAccentColor =
    activeExpiryWindow && activeExpiryRemainingSec > 0
      ? activeExpiryWindow.direction === 'UP'
        ? '#22C55E'
        : '#EF4444'
      : effectiveDirection === 'UP'
        ? '#22C55E'
        : effectiveDirection === 'DOWN' || effectiveDirection === 'LOCKED'
          ? '#EF4444'
          : effectiveDirection === 'NO TRADE'
            ? '#F59E0B'
            : effectiveDirection === 'ANALYZING'
              ? '#38BDF8'
              : '#22C55E';

  const completedPairDigits = lastCompletedTrade
    ? getPairById(
        signalHistory.find((s) => s.id === lastCompletedTrade.signalId)?.pairId ?? selectedPairId
      ).digits
    : pair.digits;

  return (
    <div className="space-y-4">
      <SetupControlBar />

      {feedError && (
        <div className="bg-red-950/45 border border-red-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertOctagon className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-[#EF4444]">Network Error</p>
              <p className="text-xs text-slate-300 mt-0.5">{feedError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadPairData(selectedPairId)}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs font-semibold text-red-200 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {isLocked && (
        <div className="bg-red-950/45 border border-red-500/40 rounded-2xl p-4 flex items-start gap-3">
          <AlertOctagon className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-[#EF4444]">Stop Trading Today</p>
            <p className="text-xs text-slate-300 mt-0.5">
              Daily loss limit or max trades reached. Wait for the next trading day.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Primary Circular Instrument Console */}
        <section className="lg:col-span-7 bg-[#0B1221] border border-slate-800/90 rounded-2xl p-4 sm:p-6 space-y-5 sm:space-y-6 flex flex-col justify-between">
          {/* Header Row with Live SVG Price Sparkline */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
            <div className="flex items-center gap-3">
              <PairIcon pairId={selectedPairId} size={34} />
              <div>
                <h1 className="font-display font-bold text-lg sm:text-xl text-[#F8FAFC] tracking-tight">
                  {liveSignal.symbol}
                  {settings.marketMode === 'OTC' ? ' (OTC)' : ''}
                </h1>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-slate-400 mt-0.5 font-mono-num">
                  <span className="inline-flex items-center gap-1">
                    <BrokerIcon broker={settings.broker} size={15} />
                    <span>{settings.broker}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{settings.expiry} Expiry</span>
                  <span aria-hidden="true">·</span>
                  <span>Bar {formatTimer(secondsToClose)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-4 ml-auto">
              <div className="hidden sm:block">
                <LiveTrendSparklineSvg candles={pairCandles} />
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-400">Live Price</div>
                <div className="font-mono-num text-xl font-bold text-[#F8FAFC]">
                  {currentLivePrice.toFixed(pair.digits)}
                </div>
              </div>
            </div>
          </div>

          {/* Closed Trade Summary Banner */}
          {isIdle && lastCompletedTrade && (
            <div
              className={`w-full rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num ${
                lastCompletedTrade.outcome === 'WIN'
                  ? 'bg-emerald-500/10 border-emerald-500/35 text-[#22C55E]'
                  : lastCompletedTrade.outcome === 'LOSS'
                    ? 'bg-red-500/10 border-red-500/35 text-[#EF4444]'
                    : 'bg-slate-800/60 border-slate-700 text-slate-300'
              }`}
            >
              <span className="flex items-center gap-2 font-semibold">
                {lastCompletedTrade.outcome === 'WIN' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>
                  Trade Closed: {lastCompletedTrade.outcome} · {lastCompletedTrade.symbol}{' '}
                  {lastCompletedTrade.direction} ({lastCompletedTrade.expiry})
                </span>
              </span>
              <span>
                {lastCompletedTrade.entryPrice.toFixed(completedPairDigits)} →{' '}
                {lastCompletedTrade.exitPrice.toFixed(completedPairDigits)}
              </span>
            </div>
          )}

          {/* Centerpiece Circular Instrument Hub */}
          <div className="flex flex-col items-center justify-center py-2 space-y-5">
            {/* 1. IDLE: 60-Tick Chronograph Bezel + Circular START BOT Button */}
            {isIdle && (
              <>
                <div className="relative w-[240px] h-[240px] flex items-center justify-center">
                  <InstrumentBezelSvg size={240} value={100} max={100} color="#16A34A" />

                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={startBotAnalysis}
                    className="relative w-44 h-44 rounded-full bg-gradient-to-b from-[#22C55E] to-[#15803D] hover:from-emerald-400 hover:to-[#16A34A] active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 shadow-[0_0_45px_rgba(34,197,94,0.28)] transition-all duration-150 flex flex-col items-center justify-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400/50"
                  >
                    <Play className="w-8 h-8 fill-current ml-0.5" />
                    <span className="font-display font-bold text-lg tracking-tight leading-none">
                      {lastCompletedTrade ? 'NEXT TRADE' : 'START BOT'}
                    </span>
                    <span className="text-[11px] font-mono-num font-semibold text-slate-950/80">
                      {liveSignal.symbol} · {settings.expiry}
                    </span>
                  </button>
                </div>

                <p className="text-xs text-slate-400 text-center max-w-md leading-relaxed">
                  {lastCompletedTrade
                    ? 'Previous trade closed. Tap the circle whenever you are ready for the next single UP or DOWN signal.'
                    : 'Tap the circle to scan trend, momentum, and volatility for 1 directional trade. After expiry settles, the bot closes automatically.'}
                </p>
              </>
            )}

            {/* 2. ANALYZING: 60-Tick Precision Progress Scanner */}
            {isAnalyzing && (
              <>
                <div className="relative w-[240px] h-[240px] flex items-center justify-center">
                  <InstrumentBezelSvg size={240} value={analysisProgress} max={100} color="#38BDF8" />
                  <div className="w-44 h-44 rounded-full bg-[#060B16] border border-slate-800 flex flex-col items-center justify-center text-center px-3">
                    <span className="text-[11px] font-medium text-cyan-300 tracking-wide">
                      Scanning Live Setup
                    </span>
                    <span className="font-mono-num text-3xl font-bold text-[#F8FAFC] mt-0.5">
                      {analysisProgress}%
                    </span>
                    <span className="text-[11px] font-mono-num text-slate-400 mt-1">
                      {liveSignal.symbol} · {settings.expiry}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-400 text-center max-w-sm">
                  Waiting for aligned trend, momentum & tick impulse before locking an entry.
                </p>

                <div className="w-full grid grid-cols-2 sm:grid-cols-4 gap-2 text-center pt-1">
                  {analysisSteps.map((step) => (
                    <div key={step.label} className="space-y-1">
                      <div
                        className={`h-1 rounded-full transition-colors ${
                          step.done ? 'bg-[#22C55E]' : 'bg-slate-800'
                        }`}
                      />
                      <span
                        className={`text-[11px] block leading-tight ${
                          step.done ? 'text-slate-200 font-medium' : 'text-slate-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={stopBot}
                  className="text-xs text-slate-400 hover:text-slate-200 underline-offset-4 hover:underline cursor-pointer"
                >
                  Cancel Analysis
                </button>
              </>
            )}

            {/* 3. RESULT: Active Directional Call & Expiry Dial */}
            {isResult && (
              <>
                <div className="relative w-[240px] h-[240px] flex items-center justify-center">
                  <InstrumentBezelSvg
                    size={240}
                    value={
                      activeExpiryWindow && activeExpiryRemainingSec > 0
                        ? activeExpiryRemainingSec
                        : isLocked
                          ? 0
                          : displaySignal.strength
                    }
                    max={
                      activeExpiryWindow && activeExpiryRemainingSec > 0
                        ? activeExpiryTotalSec
                        : 100
                    }
                    color={dialAccentColor}
                  />

                  {activeExpiryWindow && activeExpiryRemainingSec > 0 ? (
                    <div
                      className={`w-44 h-44 rounded-full bg-[#060B16] border flex flex-col items-center justify-center text-center px-3 ${
                        activeExpiryWindow.direction === 'UP'
                          ? 'border-emerald-500/45 shadow-[0_0_36px_rgba(34,197,94,0.16)]'
                          : 'border-red-500/45 shadow-[0_0_36px_rgba(239,68,68,0.16)]'
                      }`}
                    >
                      <div
                        className={`inline-flex items-center gap-1 font-display font-bold text-lg ${
                          activeExpiryWindow.direction === 'UP' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                        }`}
                      >
                        {activeExpiryWindow.direction === 'UP' ? (
                          <ArrowUp className="w-5 h-5" />
                        ) : (
                          <ArrowDown className="w-5 h-5" />
                        )}
                        <span>{activeExpiryWindow.direction === 'UP' ? 'CALL / UP' : 'PUT / DOWN'}</span>
                      </div>
                      <span className="font-mono-num text-3xl font-bold text-[#F8FAFC] mt-0.5">
                        {formatTimer(activeExpiryRemainingSec)}
                      </span>
                      <span
                        className={`text-[11px] font-mono-num font-semibold mt-1 ${
                          liveAhead ? 'text-[#22C55E]' : 'text-[#EF4444]'
                        }`}
                      >
                        {liveAhead ? 'In Profit' : 'Behind'} · Str {displaySignal.strength}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={
                        effectiveDirection === 'LOCKED'
                          ? stopBot
                          : effectiveDirection === 'NO TRADE'
                            ? startBotAnalysis
                            : triggerBotTradeTimer
                      }
                      className={`w-44 h-44 rounded-full bg-[#060B16] border transition-transform hover:scale-[1.02] active:scale-[0.98] flex flex-col items-center justify-center text-center px-3 cursor-pointer ${
                        effectiveDirection === 'UP'
                          ? 'border-emerald-500/45 shadow-[0_0_36px_rgba(34,197,94,0.16)]'
                          : effectiveDirection === 'NO TRADE'
                            ? 'border-amber-500/45 shadow-[0_0_36px_rgba(245,158,11,0.16)]'
                            : 'border-red-500/45 shadow-[0_0_36px_rgba(239,68,68,0.16)]'
                      }`}
                    >
                      {effectiveDirection === 'UP' ? (
                        <ArrowUp className="w-7 h-7 text-[#22C55E]" />
                      ) : effectiveDirection === 'NO TRADE' ? (
                        <ShieldAlert className="w-7 h-7 text-[#F59E0B]" />
                      ) : (
                        <ArrowDown className="w-7 h-7 text-[#EF4444]" />
                      )}
                      <span
                        className={`font-display font-bold text-2xl leading-tight mt-0.5 ${
                          effectiveDirection === 'LOCKED'
                            ? 'text-[#EF4444]'
                            : effectiveDirection === 'NO TRADE'
                              ? 'text-[#F59E0B]'
                              : effectiveDirection === 'UP'
                                ? 'text-[#22C55E]'
                                : 'text-[#EF4444]'
                        }`}
                      >
                        {effectiveDirection === 'LOCKED'
                          ? 'LOCKED'
                          : effectiveDirection === 'NO TRADE'
                            ? 'WAIT'
                            : effectiveDirection === 'UP'
                              ? 'CALL / UP'
                              : 'PUT / DOWN'}
                      </span>
                      <span className="font-mono-num text-xs text-slate-300 mt-1">
                        {effectiveDirection === 'LOCKED'
                          ? 'Daily limit hit'
                          : effectiveDirection === 'NO TRADE'
                            ? `No Edge · Str ${displaySignal.strength}/100`
                            : `Strength ${displaySignal.strength}/100`}
                      </span>
                    </button>
                  )}
                </div>

                {/* Active Trade Details Strip */}
                {activeExpiryWindow && activeExpiryRemainingSec > 0 ? (
                  <div className="w-full flex flex-wrap items-center justify-between gap-3 px-1 text-xs font-mono-num">
                    <span className="text-slate-300">
                      Entry:{' '}
                      <strong className="text-[#F8FAFC]">{activeExpiryWindow.entryPrice.toFixed(pair.digits)}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-amber-300">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Closes in {formatTimer(activeExpiryRemainingSec)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={stopBot}
                      className="px-3 py-1.5 rounded-lg border border-slate-700 hover:border-slate-600 text-slate-300 hover:text-white text-xs cursor-pointer transition-colors"
                    >
                      Close Trade
                    </button>
                  </div>
                ) : (
                  <div className="w-full flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={startBotAnalysis}
                      className="py-2.5 px-5 rounded-xl bg-[#22C55E] hover:bg-emerald-400 text-slate-950 font-display font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{effectiveDirection === 'NO TRADE' ? 'Scan Again' : 'Next Trade'}</span>
                    </button>

                    {effectiveDirection === 'NO TRADE' &&
                      bestActivePair &&
                      bestActivePair.direction !== 'NO TRADE' &&
                      bestActivePair.pairId !== selectedPairId && (
                        <button
                          type="button"
                          onClick={() => analyzeBestPair(bestActivePair.pairId)}
                          className="py-2.5 px-4 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-display font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>Switch to {bestActivePair.symbol}</span>
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={stopBot}
                      className="py-2.5 px-4 rounded-xl border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Close</span>
                    </button>
                  </div>
                )}

                {/* 5-Category Technical Agreement Bars + Reasons */}
                <div className="w-full pt-4 border-t border-slate-800/80 space-y-3 text-xs">
                  <div className="grid grid-cols-5 gap-2">
                    {displaySignal.categories.map((cat) => {
                      const pct = Math.min(100, Math.round((cat.score / cat.weight) * 100));
                      const barColor =
                        cat.vote === 'UP'
                          ? 'bg-[#22C55E]'
                          : cat.vote === 'DOWN'
                            ? 'bg-[#EF4444]'
                            : 'bg-slate-500';
                      return (
                        <div key={cat.id} className="space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-400">
                            <span className="truncate">{cat.label.split(' ')[0]}</span>
                            <span className="text-slate-200">{cat.score}/{cat.weight}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <ul className="space-y-1 text-slate-300">
                    {(displaySignal.reasons.length > 0
                      ? displaySignal.reasons.slice(0, 3)
                      : ['Evaluating trend, momentum, and volatility alignment.']
                    ).map((reason) => (
                      <li key={reason} className="flex items-start gap-2">
                        <span className="text-slate-500">·</span>
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/60 text-[11px] font-mono-num text-slate-400">
                    <div className="flex flex-wrap items-center gap-3">
                      {displaySignal.timeframeBiases.map((b) => (
                        <span key={b.timeframe}>
                          {b.timeframe}{' '}
                          <strong
                            className={
                              b.direction === 'UP'
                                ? 'text-[#22C55E]'
                                : b.direction === 'DOWN'
                                  ? 'text-[#EF4444]'
                                  : 'text-slate-300'
                            }
                          >
                            {b.direction}
                          </strong>
                        </span>
                      ))}
                      {displaySignal.qualityGrade && (
                        <span>
                          Grade <strong className="text-slate-200">{displaySignal.qualityGrade}</strong>
                        </span>
                      )}
                      {displaySignal.indicators.choppiness != null && (
                        <span>
                          CHOP <strong className="text-slate-200">{displaySignal.indicators.choppiness.toFixed(0)}</strong>
                        </span>
                      )}
                      {displaySignal.indicators.supertrendDir && (
                        <span>
                          ST{' '}
                          <strong
                            className={
                              displaySignal.indicators.supertrendDir === 'UP' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                            }
                          >
                            {displaySignal.indicators.supertrendDir}
                          </strong>
                        </span>
                      )}
                    </div>
                    <span>Bar {formatTimer(secondsToClose)} / {tfTotalSec}s</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Honest Disclaimer Line */}
          <div className="pt-3 border-t border-slate-800/70 flex items-start gap-2 text-[11px] text-slate-400">
            <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Ahsan FX Strength (0–100) measures multi-timeframe technical indicator confluence — it is not a
              guaranteed win rate. Break-even at 85% payout is 54.1%.
            </span>
          </div>
        </section>

        {/* Right: Clean Session Metrics, Best Pair & Signal Log */}
        <aside className="lg:col-span-5 bg-[#0B1221] border border-slate-800/90 rounded-2xl divide-y divide-slate-800/80">
          <div className="grid grid-cols-3 divide-x divide-slate-800/80 py-4 text-center">
            <div className="px-2">
              <div className="text-[11px] text-slate-400">Stake</div>
              <div className="font-mono-num text-sm font-bold text-[#22C55E] mt-0.5">
                ${suggestedStake.toFixed(2)}
              </div>
            </div>
            <div className="px-2">
              <div className="text-[11px] text-slate-400">Session</div>
              <div className="font-mono-num text-sm font-bold text-slate-100 mt-0.5">
                {sessionWins}W / {sessionLosses}L
              </div>
            </div>
            <div className="px-2">
              <div className="text-[11px] text-slate-400">Win Rate</div>
              <div className="font-mono-num text-sm font-bold text-slate-100 mt-0.5">
                {sessionWinRate === '--' ? '--' : `${sessionWinRate}%`}
              </div>
            </div>
          </div>

          {bestActivePair && (
            <div className="p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <PairIcon pairId={bestActivePair.pairId} size={28} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] text-amber-300 font-medium">
                    <Award className="w-3.5 h-3.5 shrink-0" />
                    <span>Top Setup Right Now</span>
                  </div>
                  <div className="text-sm font-display font-bold text-[#F8FAFC] mt-0.5 truncate">
                    {bestActivePair.symbol}{' '}
                    <span
                      className={`font-mono-num text-xs font-semibold ${
                        bestActivePair.direction === 'UP'
                          ? 'text-[#22C55E]'
                          : bestActivePair.direction === 'DOWN'
                            ? 'text-[#EF4444]'
                            : 'text-slate-400'
                      }`}
                    >
                      {bestActivePair.direction} · {bestActivePair.strength}/100
                      {bestActivePair.qualityGrade ? ` · ${bestActivePair.qualityGrade}` : ''}
                    </span>
                  </div>
                </div>
              </div>
              {bestActivePair.pairId !== selectedPairId && !activeExpiryWindow && (
                <button
                  type="button"
                  onClick={() => analyzeBestPair(bestActivePair.pairId)}
                  className="min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 shrink-0 cursor-pointer transition-colors"
                >
                  Analyze
                </button>
              )}
            </div>
          )}

          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                Recent Signals ({signalHistory.length})
              </span>
              {signalHistory.length > 0 && (
                <button
                  type="button"
                  onClick={clearSignalHistory}
                  className="text-slate-500 hover:text-[#EF4444] text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {signalHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Tap <strong className="text-slate-200">START BOT</strong> to take 1 trade. After expiry settles, it
                closes automatically until you take the next trade.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70 max-h-[340px] overflow-y-auto">
                {signalHistory.slice(0, 15).map((sh) => {
                  const d = getPairById(sh.pairId).digits;
                  return (
                    <div
                      key={sh.id}
                      className="py-2.5 flex items-center justify-between gap-2 text-xs font-mono-num"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold ${
                              sh.direction === 'UP' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                            }`}
                          >
                            {sh.direction}
                          </span>
                          <span className="text-slate-100 font-semibold">{sh.symbol}</span>
                          <span className="text-[11px] text-slate-500">{sh.expiry}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {new Date(sh.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}{' '}
                          · {sh.entryPrice.toFixed(d)}
                          {sh.exitPrice !== undefined ? ` → ${sh.exitPrice.toFixed(d)}` : ''}
                        </div>
                      </div>

                      {sh.outcome === 'PENDING' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateSignalOutcome(sh.id, 'WIN')}
                            className="min-h-[36px] min-w-[36px] px-2.5 py-1 rounded-lg bg-emerald-500/15 text-[#22C55E] hover:bg-emerald-500/25 text-xs font-semibold cursor-pointer"
                          >
                            W
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSignalOutcome(sh.id, 'LOSS')}
                            className="min-h-[36px] min-w-[36px] px-2.5 py-1 rounded-lg bg-red-500/15 text-[#EF4444] hover:bg-red-500/25 text-xs font-semibold cursor-pointer"
                          >
                            L
                          </button>
                        </div>
                      ) : (
                        <span
                          className={`text-[11px] font-bold shrink-0 ${
                            sh.outcome === 'WIN'
                              ? 'text-[#22C55E]'
                              : sh.outcome === 'LOSS'
                                ? 'text-[#EF4444]'
                                : 'text-slate-400'
                          }`}
                        >
                          {sh.outcome}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
