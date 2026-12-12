import React from 'react';
import { AlertTriangle, Play, Square } from 'lucide-react';
import { BROKER_CHOICES, EXPIRY_OPTIONS, TRADING_PAIRS, getPairById } from '../engine/constants';
import { t } from '../services/i18n';
import { useAnalyzerStore } from '../store/useAnalyzerStore';
import { BrokerChoice, ExpiryOption, MarketMode, RiskPreset } from '../types/trading';

const RISK_OPTIONS: Array<{ value: RiskPreset; label: string }> = [
  { value: 'CONSERVATIVE', label: 'Conservative (80+)' },
  { value: 'MODERATE', label: 'Moderate (70+)' },
  { value: 'AGGRESSIVE', label: 'Aggressive (60+)' },
];

export const SetupControlBar: React.FC<{ showCompactStart?: boolean }> = ({
  showCompactStart = false,
}) => {
  const selectedPairId = useAnalyzerStore((s) => s.selectedPairId);
  const setSelectedPair = useAnalyzerStore((s) => s.setSelectedPair);
  const settings = useAnalyzerStore((s) => s.settings);
  const updateSettings = useAnalyzerStore((s) => s.updateSettings);
  const engineRunning = useAnalyzerStore((s) => s.engineRunning);
  const toggleEngineRunning = useAnalyzerStore((s) => s.toggleEngineRunning);

  const activePair = getPairById(selectedPairId);
  const cryptoPairs = TRADING_PAIRS.filter((p) => p.assetClass === 'CRYPTO');
  const forexPairs = TRADING_PAIRS.filter((p) => p.assetClass === 'FOREX');
  const lang = settings.language;

  return (
    <section className="space-y-2.5">
      <div className="bg-[#0B1221] border border-slate-800/90 rounded-2xl p-3 sm:p-4">
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            showCompactStart ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
          } gap-3 items-end`}
        >
          {/* 1. Market Mode */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              1. Market
            </label>
            <div className="grid grid-cols-2 gap-1 bg-[#060B16] p-1 rounded-lg border border-slate-800">
              {(['LIVE', 'OTC'] as MarketMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateSettings({ marketMode: mode })}
                  className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    settings.marketMode === mode
                      ? 'bg-slate-800 text-[#F8FAFC]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'LIVE' ? 'Live' : 'OTC'}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Broker */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              2. Broker
            </label>
            <select
              value={settings.broker}
              onChange={(e) => updateSettings({ broker: e.target.value as BrokerChoice })}
              className="w-full h-[38px] bg-[#060B16] border border-slate-800 rounded-lg px-3 text-xs font-medium text-[#F8FAFC] focus:outline-none focus:border-emerald-500/60"
            >
              {BROKER_CHOICES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Asset / Pair */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              3. Pair ({activePair.assetClass})
            </label>
            <select
              value={selectedPairId}
              onChange={(e) => setSelectedPair(e.target.value)}
              className="w-full h-[38px] bg-[#060B16] border border-slate-800 rounded-lg px-3 text-xs font-mono-num font-semibold text-[#F8FAFC] focus:outline-none focus:border-emerald-500/60"
            >
              <optgroup label="Live Crypto (Binance / OKX)">
                {cryptoPairs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.symbol}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Live Forex">
                {forexPairs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.symbol}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* 4. Expiry */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              4. Expiry
            </label>
            <div className="grid grid-cols-6 gap-1 bg-[#060B16] p-1 rounded-lg border border-slate-800">
              {EXPIRY_OPTIONS.map((exp: ExpiryOption) => (
                <button
                  key={exp}
                  type="button"
                  onClick={() => updateSettings({ expiry: exp })}
                  className={`py-1.5 rounded text-[11px] font-mono-num transition-colors cursor-pointer ${
                    settings.expiry === exp
                      ? 'bg-[#22C55E] text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {exp}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Risk Preset */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              5. Risk Filter
            </label>
            <select
              value={settings.riskLevel}
              onChange={(e) => updateSettings({ riskLevel: e.target.value as RiskPreset })}
              className="w-full h-[38px] bg-[#060B16] border border-slate-800 rounded-lg px-3 text-xs font-medium text-[#F8FAFC] focus:outline-none focus:border-emerald-500/60"
            >
              {RISK_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {showCompactStart && (
            <div>
              <button
                type="button"
                onClick={toggleEngineRunning}
                className={`w-full h-[38px] rounded-lg font-display font-bold text-xs tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  engineRunning
                    ? 'bg-red-500/15 border border-red-500/50 text-red-300 hover:bg-red-500/25'
                    : 'bg-[#22C55E] text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {engineRunning ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    STOP BOT
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    START BOT
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {settings.marketMode === 'OTC' && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 flex items-start gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{t(lang, 'otcNotice')}</span>
        </div>
      )}
    </section>
  );
};
