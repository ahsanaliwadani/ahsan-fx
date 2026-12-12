import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, RefreshCw, Sparkles } from 'lucide-react';
import { rankBestPairs } from '../engine/analyzer';
import { CORE_PAIRS, getPairDefinition } from '../engine/constants';
import { computePairLiveAccuracy } from '../engine/liveTracker';
import { useSignalDeskStore } from '../store/useSignalDeskStore';

type SortField = 'rank' | 'strength' | 'oos' | 'live';

export const ScannerView: React.FC = () => {
  const customPairs = useSignalDeskStore((s) => s.customPairs);
  const signalsByPair = useSignalDeskStore((s) => s.signalsByPair);
  const validationByPair = useSignalDeskStore((s) => s.validationByPair);
  const candlesByPair = useSignalDeskStore((s) => s.candlesByPair);
  const liveSignals = useSignalDeskStore((s) => s.liveSignals);
  const scannerLoading = useSignalDeskStore((s) => s.scannerLoading);
  const scannerProgress = useSignalDeskStore((s) => s.scannerProgress);
  const runScannerSweep = useSignalDeskStore((s) => s.runScannerSweep);
  const selectPair = useSignalDeskStore((s) => s.selectPair);
  const setActiveTab = useSignalDeskStore((s) => s.setActiveTab);

  const [sortBy, setSortBy] = useState<SortField>('rank');

  const allPairs = useMemo(() => [...CORE_PAIRS, ...customPairs], [customPairs]);

  const liveStatsByPair = useMemo(() => {
    const map: Record<string, { winRate: number | null; count: number; paused: boolean }> = {};
    for (const p of allPairs) {
      const acc = computePairLiveAccuracy(liveSignals, p.id);
      map[p.id] = { winRate: acc.last30WinRate, count: acc.last30Count, paused: acc.isAutoPaused };
    }
    return map;
  }, [allPairs, liveSignals]);

  const ranked = useMemo(() => {
    const signals = Object.values(signalsByPair);
    const items = rankBestPairs(signals, liveStatsByPair);
    if (sortBy === 'strength') {
      return [...items].sort((a, b) => b.strength - a.strength);
    }
    if (sortBy === 'oos') {
      return [...items].sort((a, b) => b.oosWinRate - a.oosWinRate);
    }
    if (sortBy === 'live') {
      return [...items].sort((a, b) => (b.liveWinRate ?? -1) - (a.liveWinRate ?? -1));
    }
    return items;
  }, [signalsByPair, liveStatsByPair, sortBy]);

  const bestCandidate = useMemo(() => {
    const signals = Object.values(signalsByPair);
    return rankBestPairs(signals, liveStatsByPair)[0] ?? null;
  }, [signalsByPair, liveStatsByPair]);

  const handleOpenPair = (pairId: string) => {
    selectPair(pairId);
    setActiveTab('terminal');
  };

  return (
    <div className="space-y-5">
      {/* Top Action Header */}
      <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-[#F8FAFC]">Multi-Pair Live Scanner</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Scans {allPairs.length} live pairs using multi-timeframe rules, walk-forward ML, and regime filters.
            Break-even at 85% payout is 54.1%; Tradable pairs require &gt;56% out-of-sample win rate across 30+ trades.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {scannerLoading && (
            <span className="text-xs font-mono-num text-emerald-400">
              Scanning {scannerProgress.done}/{scannerProgress.total}...
            </span>
          )}
          <button
            type="button"
            disabled={scannerLoading}
            onClick={() => void runScannerSweep(false)}
            className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-semibold text-xs flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scannerLoading ? 'animate-spin' : ''}`} />
            {scannerLoading ? 'Scanning Exchanges...' : 'Scan All Pairs'}
          </button>
        </div>
      </div>

      {/* Best Pair Right Now */}
      {bestCandidate && (
        <div className="bg-[#0B1221] border border-emerald-500/35 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-400 uppercase tracking-wider">
              <Sparkles className="w-4 h-4" />
              Best Pair Right Now
            </div>
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="font-display font-bold text-2xl text-[#F8FAFC]">{bestCandidate.symbol}</span>
              <span
                className={`font-mono-num text-sm font-bold ${
                  bestCandidate.direction === 'UP'
                    ? 'text-[#22C55E]'
                    : bestCandidate.direction === 'DOWN'
                    ? 'text-[#EF4444]'
                    : 'text-amber-400'
                }`}
              >
                {bestCandidate.direction} · Strength {bestCandidate.strength}/100
              </span>
              <span className="text-xs font-mono-num text-slate-400">
                OOS {bestCandidate.oosWinRate.toFixed(1)}% · Regime {bestCandidate.regime} · Suggested{' '}
                {bestCandidate.suggestedExpiry}
              </span>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
              {bestCandidate.reasons.map((r) => (
                <li key={r}>· {r}</li>
              ))}
            </ul>
          </div>

          <button
            type="button"
            onClick={() => handleOpenPair(bestCandidate.pairId)}
            className="px-4 py-2.5 rounded-lg bg-[#060B16] border border-slate-700 hover:border-emerald-500/60 text-xs font-semibold text-[#F8FAFC] shrink-0 cursor-pointer"
          >
            Open on Terminal
          </button>
        </div>
      )}

      {/* Sort Controls & Grid */}
      <div className="bg-[#0B1221] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-slate-300">
            Ranked Assets ({ranked.length}/{allPairs.length} analyzed)
          </span>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-400 mr-1">Sort by:</span>
            {(
              [
                ['rank', 'Best Rank'],
                ['strength', 'Strength'],
                ['oos', 'OOS Win %'],
                ['live', 'Live Win %'],
              ] as Array<[SortField, string]>
            ).map(([field, label]) => (
              <button
                key={field}
                type="button"
                onClick={() => setSortBy(field)}
                className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  sortBy === field
                    ? 'bg-slate-800 text-[#F8FAFC] font-medium'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800/80 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-3 px-4">Pair</th>
                <th className="py-3 px-4">Price</th>
                <th className="py-3 px-4">Signal</th>
                <th className="py-3 px-4">Strength</th>
                <th className="py-3 px-4">Regime</th>
                <th className="py-3 px-4">ML UP Prob</th>
                <th className="py-3 px-4">OOS Win Rate</th>
                <th className="py-3 px-4">Live (Last 30)</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {allPairs.map((pairDef) => {
                const sig = signalsByPair[pairDef.id];
                const rep = validationByPair[pairDef.id];
                const candles = candlesByPair[pairDef.id]?.['1m'] ?? [];
                const price = sig?.entryPrice ?? candles[candles.length - 1]?.close;
                const liveStat = liveStatsByPair[pairDef.id];
                const def = getPairDefinition(pairDef.id, customPairs);

                return (
                  <tr
                    key={pairDef.id}
                    onClick={() => handleOpenPair(pairDef.id)}
                    className="hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono-num font-semibold text-[#F8FAFC]">
                      {pairDef.symbol}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-200">
                      {price !== undefined ? price.toFixed(def.digits) : 'Not loaded'}
                    </td>
                    <td className="py-3 px-4">
                      {sig ? (
                        <span
                          className={`inline-flex items-center gap-1 font-mono-num font-bold ${
                            sig.direction === 'UP'
                              ? 'text-[#22C55E]'
                              : sig.direction === 'DOWN'
                              ? 'text-[#EF4444]'
                              : 'text-amber-400'
                          }`}
                        >
                          {sig.direction === 'UP' ? (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          ) : sig.direction === 'DOWN' ? (
                            <ArrowDownRight className="w-3.5 h-3.5" />
                          ) : (
                            <Minus className="w-3.5 h-3.5" />
                          )}
                          {sig.direction}
                        </span>
                      ) : (
                        <span className="text-slate-500">--</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {sig ? (
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 rounded-full bg-[#060B16] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                sig.direction === 'UP'
                                  ? 'bg-[#22C55E]'
                                  : sig.direction === 'DOWN'
                                  ? 'bg-[#EF4444]'
                                  : 'bg-amber-400'
                              }`}
                              style={{ width: `${sig.strength}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-slate-200">{sig.strength}</span>
                        </div>
                      ) : (
                        <span className="text-slate-500">--</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-300">
                      {sig?.regime ?? '--'}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-300">
                      {sig ? `${(sig.mlPrediction.probUp * 100).toFixed(1)}%` : '--'}
                    </td>
                    <td className="py-3 px-4 font-mono-num">
                      {rep ? (
                        <span className={rep.testWinRate > 56 ? 'text-emerald-400' : 'text-amber-300'}>
                          {rep.testWinRate.toFixed(1)}% ({rep.testTrades})
                        </span>
                      ) : (
                        <span className="text-slate-500">--</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-slate-300">
                      {liveStat?.winRate !== null
                        ? `${liveStat.winRate.toFixed(1)}% (${liveStat.count})`
                        : 'No trades'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {liveStat?.paused ? (
                        <span className="text-rose-400 font-medium">Auto-Paused (&lt;52%)</span>
                      ) : rep ? (
                        <span className={rep.status === 'TRADABLE' ? 'text-emerald-400 font-medium' : 'text-slate-400'}>
                          {rep.status === 'TRADABLE' ? 'Tradable' : 'Not recommended'}
                        </span>
                      ) : (
                        <span className="text-slate-500">Pending scan</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
