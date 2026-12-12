import React from 'react';
import {
  AlertOctagon,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Lock,
  Minus,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { BREAK_EVEN_WIN_RATE_85, expiryToMinutes, getPairDefinition } from '../engine/constants';
import { rankBestPairs } from '../engine/analyzer';
import { computePairLiveAccuracy } from '../engine/liveTracker';
import { useSignalDeskStore } from '../store/useSignalDeskStore';
import { TrendBias } from '../types/trading';

function biasLabel(bias: TrendBias): { text: string; cls: string } {
  if (bias === 'UPTREND') return { text: 'UP', cls: 'text-emerald-400' };
  if (bias === 'DOWNTREND') return { text: 'DOWN', cls: 'text-rose-400' };
  return { text: 'FLAT', cls: 'text-slate-400' };
}

export const SignalPanel: React.FC<{ secondsToClose: number }> = ({ secondsToClose }) => {
  const selectedPairId = useSignalDeskStore((s) => s.selectedPairId);
  const customPairs = useSignalDeskStore((s) => s.customPairs);
  const signalsByPair = useSignalDeskStore((s) => s.signalsByPair);
  const lockedSignalByPair = useSignalDeskStore((s) => s.lockedSignalByPair);
  const engineRunning = useSignalDeskStore((s) => s.engineRunning);
  const expiry = useSignalDeskStore((s) => s.expiry);
  const broker = useSignalDeskStore((s) => s.broker);
  const marketMode = useSignalDeskStore((s) => s.marketMode);
  const riskSettings = useSignalDeskStore((s) => s.riskSettings);
  const journal = useSignalDeskStore((s) => s.journal);
  const liveSignals = useSignalDeskStore((s) => s.liveSignals);
  const logJournalTrade = useSignalDeskStore((s) => s.logJournalTrade);
  const selectPair = useSignalDeskStore((s) => s.selectPair);

  const pair = getPairDefinition(selectedPairId, customPairs);
  const previewSignal = signalsByPair[selectedPairId];
  const lockedSignal = lockedSignalByPair[selectedPairId];
  const activeSignal = lockedSignal ?? previewSignal;

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const todayTrades = journal.filter((t) => t.createdAt >= startOfDay.getTime());
  const todayPnl = todayTrades.reduce((sum, t) => sum + t.pnl, 0);
  const maxLossDollars = (riskSettings.accountBalance * riskSettings.dailyLossLimitPct) / 100;
  const riskLocked =
    todayTrades.length >= riskSettings.maxTradesPerDay || todayPnl <= -maxLossDollars;

  const stakeAmount = Number(
    ((riskSettings.accountBalance * riskSettings.riskPctPerTrade) / 100).toFixed(2)
  );

  // Best pair across scanned signals
  const allSignals = Object.values(signalsByPair);
  const liveStatsByPair: Record<string, { winRate: number | null; count: number }> = {};
  for (const s of allSignals) {
    const acc = computePairLiveAccuracy(liveSignals, s.pairId);
    liveStatsByPair[s.pairId] = { winRate: acc.last30WinRate, count: acc.last30Count };
  }
  const bestPair = rankBestPairs(allSignals, liveStatsByPair)[0] ?? null;

  const inEntryWindow = secondsToClose <= 15 && secondsToClose >= 1;
  const expirySec = expiryToMinutes(expiry) * 60;
  const activePending = liveSignals.find(
    (r) => r.pairId === selectedPairId && r.status === 'PENDING'
  );
  const pendingRemainingSec = activePending
    ? Math.max(0, activePending.resolveAt - Math.floor(Date.now() / 1000))
    : 0;

  // Ring geometry
  const strength = activeSignal?.strength ?? 0;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (strength / 100) * circumference;

  const dir = riskLocked ? 'NO TRADE' : activeSignal?.direction ?? 'NO TRADE';
  const ringColor =
    dir === 'UP' ? '#22C55E' : dir === 'DOWN' ? '#EF4444' : '#F59E0B';

  const handleQuickLog = (outcome: 'WIN' | 'LOSS') => {
    if (!activeSignal || (activeSignal.direction !== 'UP' && activeSignal.direction !== 'DOWN')) return;
    const payoutRate = 0.85;
    const pnl = outcome === 'WIN' ? Number((stakeAmount * payoutRate).toFixed(2)) : -stakeAmount;
    logJournalTrade({
      pairId: pair.id,
      symbol: pair.symbol,
      direction: activeSignal.direction,
      expiry,
      stake: stakeAmount,
      payoutRate,
      outcome,
      pnl,
      strength: activeSignal.strength,
      regime: activeSignal.regime,
      broker,
      marketMode,
    });
  };

  return (
    <aside className="w-full xl:w-[370px] shrink-0 space-y-4">
      <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-4 space-y-4">
        {/* Status Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">Signal Engine</p>
            <p className="text-xs font-mono-num text-slate-200 mt-0.5">
              {!engineRunning
                ? 'Paused (Click START ENGINE)'
                : riskLocked
                ? 'Locked by Daily Risk Guard'
                : lockedSignal
                ? 'Entry Locked (No Repaint)'
                : inEntryWindow
                ? 'Active Entry Window (Last 15s)'
                : `Monitoring · Lock in ${Math.max(0, secondsToClose - 15)}s`}
            </p>
          </div>
          <div className="text-right font-mono-num">
            <span className="text-[11px] text-slate-400 block">
              {activePending ? 'Expiry Left' : 'To Close'}
            </span>
            <span className="text-sm font-bold text-[#F8FAFC]">
              {activePending
                ? `${Math.floor(pendingRemainingSec / 60)}:${String(pendingRemainingSec % 60).padStart(2, '0')}`
                : `00:${String(secondsToClose).padStart(2, '0')}`}
            </span>
          </div>
        </div>

        {riskLocked && (
          <div className="bg-rose-500/15 border border-rose-500/40 rounded-lg p-3 flex items-start gap-2.5 text-xs text-rose-200">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-rose-100">Stop trading for today</p>
              <p className="text-[11px] text-rose-200/80 mt-0.5">
                Daily limit reached ({todayTrades.length}/{riskSettings.maxTradesPerDay} trades · PnL{' '}
                {todayPnl >= 0 ? `+$${todayPnl.toFixed(2)}` : `-$${Math.abs(todayPnl).toFixed(2)}`}).
              </p>
            </div>
          </div>
        )}

        {/* Direction + Strength Ring */}
        <div className="flex items-center justify-between gap-4 bg-[#060B16] border border-slate-800 rounded-xl p-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              {dir === 'UP' ? (
                <ArrowUpRight className="w-6 h-6 text-[#22C55E]" />
              ) : dir === 'DOWN' ? (
                <ArrowDownRight className="w-6 h-6 text-[#EF4444]" />
              ) : (
                <Minus className="w-6 h-6 text-amber-400" />
              )}
              <span
                className={`font-display font-bold text-2xl tracking-tight ${
                  dir === 'UP'
                    ? 'text-[#22C55E]'
                    : dir === 'DOWN'
                    ? 'text-[#EF4444]'
                    : 'text-amber-400'
                }`}
              >
                {dir}
              </span>
              {lockedSignal && <Lock className="w-3.5 h-3.5 text-emerald-400" aria-label="Locked signal" />}
            </div>

            <div className="text-xs font-mono-num text-slate-300 space-y-0.5">
              <div>
                Entry:{' '}
                <span className="text-[#F8FAFC] font-semibold">
                  {activeSignal ? activeSignal.entryPrice.toFixed(pair.digits) : '--'}
                </span>
              </div>
              <div className="text-slate-400">
                Regime: <span className="text-slate-200">{activeSignal?.regime ?? '--'}</span> · Expiry:{' '}
                <span className="text-slate-200">{expiry}</span> ({expirySec}s)
              </div>
            </div>
          </div>

          <div className="relative w-[84px] h-[84px] shrink-0 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 84 84">
              <circle cx="42" cy="42" r={radius} stroke="#1E293B" strokeWidth="6" fill="none" />
              <circle
                cx="42"
                cy="42"
                r={radius}
                stroke={ringColor}
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono-num font-bold text-lg text-[#F8FAFC]">{strength}</span>
              <span className="text-[9px] uppercase tracking-wider text-slate-400">Strength</span>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Strength (0–100) reflects indicator agreement, walk-forward ML fit, regime match, and out-of-sample edge —
          NOT win probability. Signals lock only in the last 10–15s before candle close.
        </p>

        {/* Score Breakdown */}
        {activeSignal && (
          <div className="space-y-2.5 pt-1">
            {[
              { label: 'Rule Confluence', value: activeSignal.breakdown.ruleConfluenceScore },
              {
                label: `Walk-Forward ML (${(activeSignal.mlPrediction.probUp * 100).toFixed(1)}% UP)`,
                value: activeSignal.breakdown.mlAlignmentScore,
              },
              { label: `Regime Fit (${activeSignal.regime})`, value: activeSignal.breakdown.regimeFitScore },
              {
                label: `OOS Test Edge (${activeSignal.oosWinRate.toFixed(1)}% vs ${BREAK_EVEN_WIN_RATE_85}%)`,
                value: activeSignal.breakdown.oosEdgeScore,
              },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">{row.label}</span>
                  <span className="font-mono-num text-slate-200">{row.value}/100</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#060B16] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500/80 rounded-full"
                    style={{ width: `${row.value}%` }}
                  />
                </div>
              </div>
            ))}

            {/* MTF Alignment */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              {(
                [
                  ['1m Trend', activeSignal.breakdown.mtf1mBias],
                  ['5m Trend', activeSignal.breakdown.mtf5mBias],
                  ['15m Trend', activeSignal.breakdown.mtf15mBias],
                ] as const
              ).map(([label, bias]) => {
                const formatted = biasLabel(bias);
                return (
                  <div key={label} className="bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 text-center">
                    <span className="block text-[10px] text-slate-400">{label}</span>
                    <span className={`font-mono-num text-xs font-semibold ${formatted.cls}`}>
                      {formatted.text}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Local Explanation + Reasons / Blockers */}
        {activeSignal && (
          <div className="space-y-2.5 border-t border-slate-800 pt-3">
            <p className="text-xs text-slate-200 leading-relaxed bg-[#060B16] border border-slate-800/80 rounded-lg p-3">
              {activeSignal.localExplanation}
            </p>

            {activeSignal.noTradeReasons.length > 0 && dir === 'NO TRADE' ? (
              <ul className="space-y-1">
                {activeSignal.noTradeReasons.slice(0, 4).map((r) => (
                  <li key={r} className="flex items-start gap-1.5 text-[11px] text-amber-300">
                    <AlertOctagon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="space-y-1">
                {activeSignal.reasons.slice(0, 4).map((r) => (
                  <li key={r} className="flex items-start gap-1.5 text-[11px] text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Quick Journal Logger */}
        {activeSignal && (activeSignal.direction === 'UP' || activeSignal.direction === 'DOWN') && !riskLocked && (
          <div className="border-t border-slate-800 pt-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Suggested Stake ({riskSettings.riskPctPerTrade}% · No Martingale)</span>
              <span className="font-mono-num text-slate-200 font-semibold">${stakeAmount.toFixed(2)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickLog('WIN')}
                className="py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 text-xs font-semibold cursor-pointer"
              >
                Log WIN (+${(stakeAmount * 0.85).toFixed(2)})
              </button>
              <button
                type="button"
                onClick={() => handleQuickLog('LOSS')}
                className="py-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 text-xs font-semibold cursor-pointer"
              >
                Log LOSS (-${stakeAmount.toFixed(2)})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact Best Pair Card */}
      {bestPair && bestPair.pairId !== selectedPairId && (
        <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider text-emerald-400 flex items-center gap-1.5 font-medium">
              <Sparkles className="w-3.5 h-3.5" /> Best Pair Right Now
            </span>
            <button
              type="button"
              onClick={() => selectPair(bestPair.pairId)}
              className="text-xs text-emerald-300 hover:text-emerald-200 font-medium flex items-center gap-1 cursor-pointer"
            >
              Open <TrendingUp className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-baseline justify-between font-mono-num">
            <span className="text-sm font-bold text-[#F8FAFC]">{bestPair.symbol}</span>
            <span className="text-xs text-slate-300">
              {bestPair.direction} · Str {bestPair.strength} · OOS {bestPair.oosWinRate.toFixed(1)}%
            </span>
          </div>
        </div>
      )}
    </aside>
  );
};
