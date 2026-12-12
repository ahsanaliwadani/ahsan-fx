import React, { useMemo } from 'react';
import { AlertTriangle, Clock, Layers, Play, Radio, Square, Zap } from 'lucide-react';
import { BROKER_CHOICES, EXPIRY_OPTIONS, TRADING_PAIRS, getPairById } from '../engine/constants';
import { useAnalyzerStore } from '../store/useAnalyzerStore';
import { BrokerChoice, ExpiryOption, MarketMode, RiskPreset } from '../types/trading';
import { BrokerIcon, PairIcon, RiskIcon } from './AssetIcons';
import { CustomSelect, CustomSelectOption } from './CustomSelect';

const RISK_OPTIONS: Array<{ value: RiskPreset; label: string; sublabel: string }> = [
  { value: 'CONSERVATIVE', label: 'Conservative', sublabel: '80+ Strict Filter' },
  { value: 'MODERATE', label: 'Moderate', sublabel: '70+ Balanced' },
  { value: 'AGGRESSIVE', label: 'Aggressive', sublabel: '60+ Fast Entries' },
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
  const livePriceByPair = useAnalyzerStore((s) => s.livePriceByPair);

  const activePair = getPairById(selectedPairId);

  const brokerOptions = useMemo<CustomSelectOption<BrokerChoice>[]>(
    () =>
      BROKER_CHOICES.map((b) => ({
        value: b,
        label: b,
        icon: <BrokerIcon broker={b} size={22} />,
      })),
    []
  );

  const pairOptions = useMemo<CustomSelectOption<string>[]>(
    () =>
      TRADING_PAIRS.map((p) => {
        const live = livePriceByPair[p.id];
        return {
          value: p.id,
          label: p.symbol,
          sublabel: p.assetClass === 'CRYPTO' ? 'Binance / OKX Live' : 'Forex Live',
          group: p.assetClass === 'CRYPTO' ? 'Live Crypto' : 'Live Forex',
          icon: <PairIcon pairId={p.id} size={24} />,
          badge: typeof live === 'number' ? live.toFixed(p.digits) : undefined,
          keywords: `${p.id} ${p.symbol} ${p.currencies.join(' ')} ${p.assetClass}`,
        };
      }),
    [livePriceByPair]
  );

  const riskOptions = useMemo<CustomSelectOption<RiskPreset>[]>(
    () =>
      RISK_OPTIONS.map((r) => ({
        value: r.value,
        label: r.label,
        sublabel: r.sublabel,
        icon: <RiskIcon risk={r.value} />,
      })),
    []
  );

  return (
    <section className="space-y-2.5">
      <div className="bg-[#0B1221] border border-slate-800/90 rounded-2xl p-3 sm:p-4">
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-3 items-end ${
            showCompactStart
              ? 'lg:grid-cols-[1fr_1.15fr_1.35fr_1.6fr_1.15fr_1fr]'
              : 'lg:grid-cols-[1.05fr_1.2fr_1.45fr_1.65fr_1.2fr]'
          }`}
        >
          {/* 1. Market Mode */}
          <div>
            <label className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              <span>Market</span>
            </label>
            <div className="grid grid-cols-2 gap-1 bg-[#060B16] p-1 rounded-xl border border-slate-800">
              {(['LIVE', 'OTC'] as MarketMode[]).map((mode) => {
                const active = settings.marketMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateSettings({ marketMode: mode })}
                    className={`min-h-[36px] sm:min-h-[32px] px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-slate-800 text-[#F8FAFC] shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode === 'LIVE' ? (
                      <Radio className={`w-3.5 h-3.5 ${active ? 'text-[#22C55E]' : 'text-slate-500'}`} />
                    ) : (
                      <Layers className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : 'text-slate-500'}`} />
                    )}
                    <span>{mode === 'LIVE' ? 'Live' : 'OTC'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Broker (Custom Dropdown with Icons) */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              Broker
            </label>
            <CustomSelect
              value={settings.broker}
              options={brokerOptions}
              onChange={(broker) => updateSettings({ broker })}
              title="Select Broker"
              menuWidthClass="min-w-[220px]"
              ariaLabel="Select broker"
            />
          </div>

          {/* 3. Pair (Custom Searchable Dropdown with Crypto/Forex Icons & Live Prices) */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              Pair ({activePair.assetClass})
            </label>
            <CustomSelect
              value={selectedPairId}
              options={pairOptions}
              onChange={setSelectedPair}
              title="Select Trading Pair"
              searchable
              searchPlaceholder="Search BTC, EUR/USD, JPY..."
              menuWidthClass="min-w-[290px]"
              ariaLabel="Select trading pair"
            />
          </div>

          {/* 4. Expiry */}
          <div>
            <label className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              <Clock className="w-3 h-3 text-slate-400" />
              <span>Expiry</span>
            </label>
            <div className="grid grid-cols-6 gap-1 bg-[#060B16] p-1 rounded-xl border border-slate-800">
              {EXPIRY_OPTIONS.map((exp: ExpiryOption) => {
                const active = settings.expiry === exp;
                const isTurbo = exp === '5s' || exp === '30s';
                return (
                  <button
                    key={exp}
                    type="button"
                    onClick={() => updateSettings({ expiry: exp })}
                    className={`min-h-[36px] sm:min-h-[32px] rounded-lg text-[11px] font-mono-num flex items-center justify-center gap-0.5 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#22C55E] text-slate-950 font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isTurbo && <Zap className={`w-2.5 h-2.5 ${active ? 'text-slate-950' : 'text-amber-400'}`} />}
                    <span>{exp}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Risk Filter (Custom Dropdown with Icons) */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              Risk Filter
            </label>
            <CustomSelect
              value={settings.riskLevel}
              options={riskOptions}
              onChange={(riskLevel) => updateSettings({ riskLevel })}
              title="Select Risk Filter"
              menuWidthClass="min-w-[240px]"
              ariaLabel="Select risk filter"
            />
          </div>

          {showCompactStart && (
            <div>
              <button
                type="button"
                onClick={toggleEngineRunning}
                className={`w-full min-h-[44px] sm:min-h-[40px] rounded-xl font-display font-bold text-xs tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  engineRunning
                    ? 'bg-red-500/15 border border-red-500/50 text-red-300 hover:bg-red-500/25'
                    : 'bg-[#22C55E] text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {engineRunning ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>STOP BOT</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>START BOT</span>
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
          <span>
            OTC Mode Note: Broker OTC quotes differ from live interbank/exchange prices. Ahsan FX analyzes real live
            market feeds for reference only.
          </span>
        </div>
      )}
    </section>
  );
};
