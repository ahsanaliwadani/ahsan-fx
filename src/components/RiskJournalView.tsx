import React, { useMemo, useState } from 'react';
import { ShieldAlert, Trash2 } from 'lucide-react';
import { BREAK_EVEN_WIN_RATE_85, getPairDefinition } from '../engine/constants';
import { useSignalDeskStore } from '../store/useSignalDeskStore';

export const RiskJournalView: React.FC = () => {
  const selectedPairId = useSignalDeskStore((s) => s.selectedPairId);
  const customPairs = useSignalDeskStore((s) => s.customPairs);
  const expiry = useSignalDeskStore((s) => s.expiry);
  const broker = useSignalDeskStore((s) => s.broker);
  const marketMode = useSignalDeskStore((s) => s.marketMode);
  const riskSettings = useSignalDeskStore((s) => s.riskSettings);
  const updateRiskSettings = useSignalDeskStore((s) => s.updateRiskSettings);
  const journal = useSignalDeskStore((s) => s.journal);
  const signalsByPair = useSignalDeskStore((s) => s.signalsByPair);
  const logJournalTrade = useSignalDeskStore((s) => s.logJournalTrade);
  const clearJournal = useSignalDeskStore((s) => s.clearJournal);

  const [manualDir, setManualDir] = useState<'UP' | 'DOWN'>('UP');

  const pair = getPairDefinition(selectedPairId, customPairs);
  const stake = Number(((riskSettings.accountBalance * riskSettings.riskPctPerTrade) / 100).toFixed(2));

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const todayTrades = journal.filter((t) => t.createdAt >= startOfDay.getTime());
  const todayPnl = todayTrades.reduce((sum, t) => sum + t.pnl, 0);
  const maxLossDollars = (riskSettings.accountBalance * riskSettings.dailyLossLimitPct) / 100;
  const riskLocked =
    todayTrades.length >= riskSettings.maxTradesPerDay || todayPnl <= -maxLossDollars;

  const stats = useMemo(() => {
    const total = journal.length;
    const wins = journal.filter((t) => t.outcome === 'WIN').length;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const netPnl = journal.reduce((s, t) => s + t.pnl, 0);

    const byPair = new Map<string, { symbol: string; pnl: number; wins: number; total: number }>();
    for (const t of journal) {
      const cur = byPair.get(t.pairId) ?? { symbol: t.symbol, pnl: 0, wins: 0, total: 0 };
      cur.pnl += t.pnl;
      if (t.outcome === 'WIN') cur.wins += 1;
      cur.total += 1;
      byPair.set(t.pairId, cur);
    }

    const pairStats = Array.from(byPair.values()).sort((a, b) => b.pnl - a.pnl);
    const bestPair = pairStats[0] ?? null;
    const worstPair = pairStats[pairStats.length - 1] ?? null;

    // Equity points chronological
    const chronological = [...journal].reverse();
    let bal = riskSettings.accountBalance;
    const equity = chronological.map((t) => {
      bal += t.pnl;
      return bal;
    });

    return { total, wins, winRate, netPnl, bestPair, worstPair, equity };
  }, [journal, riskSettings.accountBalance]);

  const svgPoints = useMemo(() => {
    if (stats.equity.length < 2) return '';
    const min = Math.min(...stats.equity);
    const max = Math.max(...stats.equity);
    const span = Math.max(max - min, 10);
    return stats.equity
      .map((val, idx) => {
        const x = (idx / (stats.equity.length - 1)) * 560;
        const y = 130 - ((val - min) / span) * 110 - 10;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [stats.equity]);

  const handleManualLog = (outcome: 'WIN' | 'LOSS') => {
    const payoutRate = 0.85;
    const pnl = outcome === 'WIN' ? Number((stake * payoutRate).toFixed(2)) : -stake;
    const sig = signalsByPair[selectedPairId];
    logJournalTrade({
      pairId: pair.id,
      symbol: pair.symbol,
      direction: manualDir,
      expiry,
      stake,
      payoutRate,
      outcome,
      pnl,
      strength: sig?.strength ?? 0,
      regime: sig?.regime ?? 'RANGING',
      broker,
      marketMode,
    });
  };

  return (
    <div className="space-y-6">
      {riskLocked && (
        <div className="bg-rose-500/15 border border-rose-500/40 rounded-xl p-4 flex items-center gap-3 text-xs text-rose-100">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
          <div>
            <p className="font-bold text-sm">Stop trading for today</p>
            <p className="text-rose-200/90 mt-0.5">
              Daily risk cap reached ({todayTrades.length}/{riskSettings.maxTradesPerDay} trades · Daily PnL{' '}
              {todayPnl >= 0 ? `+$${todayPnl.toFixed(2)}` : `-$${Math.abs(todayPnl).toFixed(2)}`}). Signal entries
              are locked until tomorrow UTC.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Stake Calculator & Daily Limits (Strictly Fixed Fractional, NO Martingale) */}
        <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display font-bold text-base text-[#F8FAFC]">Fixed Stake & Daily Guard</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Fixed 1–2% position sizing only. No martingale progression is supported.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Account Balance ($)</label>
              <input
                type="number"
                min={10}
                step={10}
                value={riskSettings.accountBalance}
                onChange={(e) =>
                  updateRiskSettings({ accountBalance: Math.max(10, Number(e.target.value) || 100) })
                }
                className="w-full h-9 bg-[#060B16] border border-slate-800 rounded-lg px-3 font-mono-num text-[#F8FAFC]"
              />
            </div>

            <div>
              <div className="flex justify-between text-slate-400 mb-1">
                <span>Risk Per Trade (1–2% target)</span>
                <span className="font-mono-num text-emerald-400 font-semibold">
                  {riskSettings.riskPctPerTrade}% (${stake.toFixed(2)})
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={3}
                step={0.25}
                value={riskSettings.riskPctPerTrade}
                onChange={(e) => updateRiskSettings({ riskPctPerTrade: Number(e.target.value) })}
                className="w-full accent-emerald-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Daily Loss Limit (%)</label>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={riskSettings.dailyLossLimitPct}
                  onChange={(e) =>
                    updateRiskSettings({ dailyLossLimitPct: Math.max(1, Number(e.target.value) || 5) })
                  }
                  className="w-full h-9 bg-[#060B16] border border-slate-800 rounded-lg px-3 font-mono-num text-[#F8FAFC]"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Max Trades / Day</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={riskSettings.maxTradesPerDay}
                  onChange={(e) =>
                    updateRiskSettings({ maxTradesPerDay: Math.max(1, Number(e.target.value) || 8) })
                  }
                  className="w-full h-9 bg-[#060B16] border border-slate-800 rounded-lg px-3 font-mono-num text-[#F8FAFC]"
                />
              </div>
            </div>
          </div>

          <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Today Trades</span>
              <span className="font-mono-num text-slate-200">
                {todayTrades.length} / {riskSettings.maxTradesPerDay}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Today PnL / Limit</span>
              <span className={`font-mono-num ${todayPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {todayPnl >= 0 ? `+$${todayPnl.toFixed(2)}` : `-$${Math.abs(todayPnl).toFixed(2)}`} / -$
                {maxLossDollars.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* Trade Journal Summary + Equity Curve */}
        <div className="lg:col-span-2 bg-[#0B1221] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-[#F8FAFC]">Trade Journal & Equity Curve</h2>
              <p className="text-xs text-slate-400">
                Break-even at 85% payout: {BREAK_EVEN_WIN_RATE_85}%. Saved locally in browser storage.
              </p>
            </div>
            {journal.length > 0 && (
              <button
                type="button"
                onClick={clearJournal}
                className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-rose-300 flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear Journal
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3">
              <span className="block text-[10px] uppercase text-slate-400">Journal Win Rate</span>
              <span
                className={`font-mono-num text-lg font-bold ${
                  stats.winRate >= BREAK_EVEN_WIN_RATE_85 ? 'text-[#22C55E]' : 'text-amber-300'
                }`}
              >
                {stats.winRate.toFixed(1)}%
              </span>
            </div>
            <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3">
              <span className="block text-[10px] uppercase text-slate-400">Net PnL</span>
              <span className={`font-mono-num text-lg font-bold ${stats.netPnl >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}`}>
                {stats.netPnl >= 0 ? `+$${stats.netPnl.toFixed(2)}` : `-$${Math.abs(stats.netPnl).toFixed(2)}`}
              </span>
            </div>
            <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3">
              <span className="block text-[10px] uppercase text-slate-400">Best Pair</span>
              <span className="font-mono-num text-sm font-bold text-slate-200 mt-1 block">
                {stats.bestPair ? `${stats.bestPair.symbol} ($${stats.bestPair.pnl.toFixed(1)})` : '--'}
              </span>
            </div>
            <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3">
              <span className="block text-[10px] uppercase text-slate-400">Worst Pair</span>
              <span className="font-mono-num text-sm font-bold text-slate-200 mt-1 block">
                {stats.worstPair ? `${stats.worstPair.symbol} ($${stats.worstPair.pnl.toFixed(1)})` : '--'}
              </span>
            </div>
          </div>

          {/* Log Trade Bar */}
          <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono-num font-semibold text-slate-200">{pair.symbol}</span>
              <select
                value={manualDir}
                onChange={(e) => setManualDir(e.target.value as 'UP' | 'DOWN')}
                className="bg-[#0B1221] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
              >
                <option value="UP">UP</option>
                <option value="DOWN">DOWN</option>
              </select>
              <span className="text-slate-400 font-mono-num">Stake ${stake.toFixed(2)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={riskLocked}
                onClick={() => handleManualLog('WIN')}
                className="px-3 py-1.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold disabled:opacity-40 cursor-pointer"
              >
                Log WIN
              </button>
              <button
                type="button"
                disabled={riskLocked}
                onClick={() => handleManualLog('LOSS')}
                className="px-3 py-1.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold disabled:opacity-40 cursor-pointer"
              >
                Log LOSS
              </button>
            </div>
          </div>

          {/* Equity Curve */}
          <div className="bg-[#060B16] border border-slate-800 rounded-lg p-3">
            {stats.equity.length >= 2 ? (
              <svg viewBox="0 0 560 140" className="w-full h-36 overflow-visible">
                <polyline
                  fill="none"
                  stroke={stats.netPnl >= 0 ? '#22C55E' : '#EF4444'}
                  strokeWidth="2.2"
                  points={svgPoints}
                />
              </svg>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                Log at least 2 trades to display your live journal equity curve.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Trade Log Table */}
      {journal.length > 0 && (
        <div className="bg-[#0B1221] border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400 bg-[#060B16]">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Pair</th>
                  <th className="py-2.5 px-4">Dir</th>
                  <th className="py-2.5 px-4">Broker</th>
                  <th className="py-2.5 px-4">Stake</th>
                  <th className="py-2.5 px-4">Outcome</th>
                  <th className="py-2.5 px-4">PnL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {journal.slice(0, 40).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 font-mono-num text-slate-400">
                      {new Date(t.createdAt).toISOString().replace('T', ' ').slice(5, 19)}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-200">{t.symbol}</td>
                    <td
                      className={`py-2.5 px-4 font-mono-num font-bold ${
                        t.direction === 'UP' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {t.direction} ({t.expiry})
                    </td>
                    <td className="py-2.5 px-4 text-slate-300">
                      {t.broker} {t.marketMode === 'OTC' ? '(OTC)' : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-300">${t.stake.toFixed(2)}</td>
                    <td
                      className={`py-2.5 px-4 font-mono-num font-bold ${
                        t.outcome === 'WIN' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {t.outcome}
                    </td>
                    <td
                      className={`py-2.5 px-4 font-mono-num font-semibold ${
                        t.pnl >= 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {t.pnl >= 0 ? `+$${t.pnl.toFixed(2)}` : `-$${Math.abs(t.pnl).toFixed(2)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
