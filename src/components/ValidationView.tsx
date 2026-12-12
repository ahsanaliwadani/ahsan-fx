import React, { useMemo } from 'react';
import { AlertTriangle, Cpu, RefreshCw, RotateCcw } from 'lucide-react';
import {
  BREAK_EVEN_WIN_RATE_85,
  TRADABLE_MIN_OOS_WIN_RATE,
  TRADABLE_MIN_TEST_TRADES,
  getPairDefinition,
} from '../engine/constants';
import { computeLiveAccuracyBreakdowns } from '../engine/liveTracker';
import { useSignalDeskStore } from '../store/useSignalDeskStore';

export const ValidationView: React.FC = () => {
  const selectedPairId = useSignalDeskStore((s) => s.selectedPairId);
  const customPairs = useSignalDeskStore((s) => s.customPairs);
  const validationByPair = useSignalDeskStore((s) => s.validationByPair);
  const liveSignals = useSignalDeskStore((s) => s.liveSignals);
  const lastRetrainAt = useSignalDeskStore((s) => s.lastRetrainAt);
  const scannerLoading = useSignalDeskStore((s) => s.scannerLoading);
  const loadPairData = useSignalDeskStore((s) => s.loadPairData);
  const retrainAllHourly = useSignalDeskStore((s) => s.retrainAllHourly);
  const clearPairPauseSignals = useSignalDeskStore((s) => s.clearPairPauseSignals);
  const clearLiveSignals = useSignalDeskStore((s) => s.clearLiveSignals);

  const pair = getPairDefinition(selectedPairId, customPairs);
  const report = validationByPair[selectedPairId];
  const liveBreakdown = useMemo(() => computeLiveAccuracyBreakdowns(liveSignals), [liveSignals]);

  // SVG Equity Curve geometry
  const curve = report?.equityCurve ?? [];
  const svgPoints = useMemo(() => {
    if (curve.length < 2) return '';
    const minBal = Math.min(...curve.map((p) => p.balance));
    const maxBal = Math.max(...curve.map((p) => p.balance));
    const span = Math.max(maxBal - minBal, 10);
    return curve
      .map((pt, idx) => {
        const x = (idx / (curve.length - 1)) * 600;
        const y = 150 - ((pt.balance - minBal) / span) * 130 - 10;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [curve]);

  const lastRetrainText = lastRetrainAt
    ? new Date(lastRetrainAt).toISOString().replace('T', ' ').slice(11, 19) + ' UTC'
    : 'Running...';

  return (
    <div className="space-y-6">
      {/* Honest Benchmark Header */}
      <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display font-bold text-lg text-[#F8FAFC]">
            Walk-Forward Validation & Live Accuracy Engine ({pair.symbol})
          </h2>
          <p className="text-xs text-slate-400">
            Trains logistic regression and auto-optimizes parameters strictly on the first 70% of candles, then tests
            out-of-sample on the remaining 30%. Break-even win rate at 85% payout is{' '}
            <strong className="text-slate-200 font-mono-num">{BREAK_EVEN_WIN_RATE_85}%</strong>. Tradable status
            requires <strong className="text-emerald-400 font-mono-num">&gt;{TRADABLE_MIN_OOS_WIN_RATE}%</strong> win
            rate across <strong className="text-emerald-400 font-mono-num">&ge;{TRADABLE_MIN_TEST_TRADES}</strong> test
            trades. Past results do not guarantee future results.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-[11px] font-mono-num text-slate-400">Last Retrain: {lastRetrainText}</span>
          <button
            type="button"
            onClick={() => void loadPairData(selectedPairId, true)}
            className="px-3 py-2 rounded-lg bg-[#060B16] border border-slate-700 hover:border-slate-500 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            Retrain {pair.baseAsset}
          </button>
          <button
            type="button"
            disabled={scannerLoading}
            onClick={() => void retrainAllHourly()}
            className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scannerLoading ? 'animate-spin' : ''}`} />
            Retrain All
          </button>
        </div>
      </div>

      {/* Out-of-Sample Report for Active Pair */}
      {report ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-[#0B1221] border border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] uppercase tracking-wider text-slate-400">Out-of-Sample Report (30% Test Split)</span>
                <h3 className="font-display font-bold text-base text-[#F8FAFC] mt-0.5">
                  {report.symbol} · {report.expiryMinutes}m Expiry
                </h3>
              </div>
              <span
                className={`text-xs font-mono-num font-bold ${
                  report.status === 'TRADABLE' ? 'text-[#22C55E]' : 'text-amber-400'
                }`}
              >
                {report.status === 'TRADABLE' ? 'STATUS: TRADABLE' : 'STATUS: NOT RECOMMENDED'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                {
                  label: 'OOS Win Rate',
                  val: `${report.testWinRate.toFixed(1)}%`,
                  cls: report.testWinRate > 56 ? 'text-[#22C55E]' : 'text-amber-300',
                },
                { label: 'Test Trades', val: String(report.testTrades), cls: 'text-[#F8FAFC]' },
                { label: 'Profit Factor', val: report.profitFactor.toFixed(2), cls: 'text-[#F8FAFC]' },
                { label: 'Max Loss Streak', val: String(report.maxLosingStreak), cls: 'text-rose-300' },
                {
                  label: 'Expectancy / $1',
                  val: `${report.expectancyPerTrade >= 0 ? '+' : ''}${report.expectancyPerTrade.toFixed(3)}`,
                  cls: report.expectancyPerTrade > 0 ? 'text-[#22C55E]' : 'text-rose-400',
                },
              ].map((stat) => (
                <div key={stat.label} className="bg-[#060B16] border border-slate-800 rounded-lg p-3">
                  <span className="block text-[10px] uppercase tracking-wider text-slate-400">{stat.label}</span>
                  <span className={`font-mono-num text-lg font-bold mt-1 block ${stat.cls}`}>{stat.val}</span>
                </div>
              ))}
            </div>

            {/* Equity Curve SVG */}
            <div className="bg-[#060B16] border border-slate-800 rounded-lg p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="text-slate-400">Out-of-Sample Simulated Equity Curve ($1,000 start · 1.5% fixed stake · 85% payout)</span>
                <span className="font-mono-num text-slate-200">
                  End:{' '}
                  {curve.length > 0 ? `$${curve[curve.length - 1].balance.toFixed(2)}` : '$1,000.00'}
                </span>
              </div>
              {curve.length >= 2 ? (
                <svg viewBox="0 0 600 160" className="w-full h-40 overflow-visible">
                  <line x1="0" y1="80" x2="600" y2="80" stroke="#1E293B" strokeDasharray="4 4" />
                  <polyline
                    fill="none"
                    stroke={
                      curve[curve.length - 1].balance >= 1000 ? '#22C55E' : '#EF4444'
                    }
                    strokeWidth="2.2"
                    points={svgPoints}
                  />
                </svg>
              ) : (
                <p className="text-xs text-slate-500 py-10 text-center">
                  Insufficient out-of-sample trades for equity curve under current strict filters.
                </p>
              )}
              <p className="text-[11px] text-slate-500 mt-2">{report.statusReason}</p>
            </div>
          </div>

          {/* Auto-Optimizer & ML Diagnostics */}
          <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="font-display font-bold text-base text-[#F8FAFC]">Auto-Optimizer & ML Model</h3>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">ML Train Accuracy (70%)</span>
                <span className="font-mono-num text-slate-200">
                  {report.mlPrediction.trainAccuracy.toFixed(1)}% ({report.mlPrediction.trainSamples} bars)
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">ML Test Accuracy (30%)</span>
                <span className="font-mono-num text-emerald-300">
                  {report.mlPrediction.testAccuracy.toFixed(1)}% ({report.mlPrediction.testSamples} bars)
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">Rule Train Win Rate</span>
                <span className="font-mono-num text-slate-200">
                  {report.trainWinRate.toFixed(1)}% ({report.trainTrades} trades)
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">Selected RSI Band</span>
                <span className="font-mono-num text-slate-200">
                  {report.optimizedParams.rsiOversold} / {report.optimizedParams.rsiOverbought}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">Selected ADX Threshold</span>
                <span className="font-mono-num text-slate-200">{report.optimizedParams.adxTrendThreshold}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">Min Strength Gate</span>
                <span className="font-mono-num text-slate-200">{report.optimizedParams.minStrength}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                <span className="text-slate-400">Overfit Param Sets Rejected</span>
                <span className="font-mono-num text-amber-300">
                  {report.optimizedParams.rejectedOverfitCount}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-400">ATR + OOS Best Expiry</span>
                <span className="font-mono-num text-emerald-400 font-bold">
                  {report.bestExpirySuggestion}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-6 text-xs text-slate-400">
          Loading walk-forward validation report for {pair.symbol}...
        </div>
      )}

      {/* Live Accuracy Tracker */}
      <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-[#F8FAFC]">
              Live Signal Accuracy Tracker (Auto-Resolved via Real Candle Closes)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Every issued signal is tracked automatically after its expiry. Any pair falling below 52% live win rate
              over its last 30 signals is auto-paused.
            </p>
          </div>
          {liveSignals.length > 0 && (
            <button
              type="button"
              onClick={clearLiveSignals}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Clear History
            </button>
          )}
        </div>

        {/* Summary Breakdown Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Per Pair */}
          <div className="bg-[#060B16] border border-slate-800 rounded-lg p-4 space-y-2.5">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Per Pair</span>
            {liveBreakdown.byPair.length === 0 ? (
              <p className="text-xs text-slate-500">No resolved live signals yet.</p>
            ) : (
              <div className="space-y-2">
                {liveBreakdown.byPair.map((p) => (
                  <div key={p.pairId} className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono-num text-slate-200">{p.pairId}</span>
                      {p.isAutoPaused && (
                        <button
                          type="button"
                          onClick={() => clearPairPauseSignals(p.pairId)}
                          className="ml-2 text-[10px] text-rose-400 underline cursor-pointer"
                        >
                          Auto-Paused (Reset)
                        </button>
                      )}
                    </div>
                    <span className="font-mono-num text-slate-300">
                      {p.overallWinRate?.toFixed(1)}% ({p.wins}W/{p.losses}L)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Per Regime */}
          <div className="bg-[#060B16] border border-slate-800 rounded-lg p-4 space-y-2.5">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Per Market Regime</span>
            {liveBreakdown.byRegime.length === 0 ? (
              <p className="text-xs text-slate-500">No resolved live signals yet.</p>
            ) : (
              <div className="space-y-2">
                {liveBreakdown.byRegime.map((b) => (
                  <div key={b.key} className="flex items-center justify-between text-xs">
                    <span className="font-mono-num text-slate-200">{b.label}</span>
                    <span className="font-mono-num text-slate-300">
                      {b.winRate.toFixed(1)}% ({b.wins}W/{b.losses}L)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Per Hour UTC */}
          <div className="bg-[#060B16] border border-slate-800 rounded-lg p-4 space-y-2.5">
            <span className="text-[11px] uppercase tracking-wider text-slate-400">Per Hour of Day (UTC)</span>
            {liveBreakdown.byHour.length === 0 ? (
              <p className="text-xs text-slate-500">No resolved live signals yet.</p>
            ) : (
              <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                {liveBreakdown.byHour.map((b) => (
                  <div key={b.key} className="flex items-center justify-between text-xs">
                    <span className="font-mono-num text-slate-200">{b.label}</span>
                    <span className="font-mono-num text-slate-300">
                      {b.winRate.toFixed(1)}% ({b.wins}W/{b.losses}L)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Live Signals Table */}
        {liveSignals.length > 0 && (
          <div className="overflow-x-auto border border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400 bg-[#060B16]">
                  <th className="py-2.5 px-3">Time (UTC)</th>
                  <th className="py-2.5 px-3">Pair</th>
                  <th className="py-2.5 px-3">Dir</th>
                  <th className="py-2.5 px-3">Str</th>
                  <th className="py-2.5 px-3">Regime</th>
                  <th className="py-2.5 px-3">Entry</th>
                  <th className="py-2.5 px-3">Resolve</th>
                  <th className="py-2.5 px-3">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {liveSignals.slice(0, 20).map((sig) => (
                  <tr key={sig.id}>
                    <td className="py-2.5 px-3 font-mono-num text-slate-400">
                      {new Date(sig.issuedAt).toISOString().replace('T', ' ').slice(11, 19)}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-200">{sig.symbol}</td>
                    <td
                      className={`py-2.5 px-3 font-mono-num font-bold ${
                        sig.direction === 'UP' ? 'text-[#22C55E]' : 'text-[#EF4444]'
                      }`}
                    >
                      {sig.direction} ({sig.expiryMinutes}m)
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-slate-300">{sig.strength}</td>
                    <td className="py-2.5 px-3 font-mono-num text-slate-400">{sig.regime}</td>
                    <td className="py-2.5 px-3 font-mono-num text-slate-300">{sig.entryPrice}</td>
                    <td className="py-2.5 px-3 font-mono-num text-slate-300">
                      {sig.resolvePrice ?? '--'}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num font-semibold">
                      <span
                        className={
                          sig.status === 'WIN'
                            ? 'text-[#22C55E]'
                            : sig.status === 'LOSS'
                            ? 'text-[#EF4444]'
                            : 'text-amber-300'
                        }
                      >
                        {sig.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Past results and out-of-sample simulations do not guarantee future market performance.</span>
        </div>
      </div>
    </div>
  );
};
