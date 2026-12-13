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

const BROKER_META: Record<BrokerChoice, { sublabel: string; keywords: string; group: string }> = {
  Quotex: { sublabel: '5s–5m Digital · Up to 95%', keywords: 'qx turbo fast payout', group: 'Binary & Digital Options' },
  'Pocket Option': { sublabel: '5s–5m · Social & Express', keywords: 'po social otc fast', group: 'Binary & Digital Options' },
  'IQ Option': { sublabel: 'Multi-Asset Binary & Digital', keywords: 'iq digital fx stocks', group: 'Binary & Digital Options' },
  'Olymp Trade': { sublabel: 'Fixed Time Trades (FTT)', keywords: 'ot ftt fixed time', group: 'Binary & Digital Options' },
  Binomo: { sublabel: 'Turbo & High/Low Options', keywords: 'bn tournament turbo', group: 'Binary & Digital Options' },
  Exnova: { sublabel: 'Binary & Digital Options', keywords: 'ex fast execution', group: 'Binary & Digital Options' },
  Deriv: { sublabel: 'Multiply, Rise/Fall & Synthetic', keywords: 'dv binary com rise fall', group: 'Binary & Digital Options' },
  ExpertOption: { sublabel: 'Short-Expiry Web & Mobile', keywords: 'eo fast mobile social', group: 'Binary & Digital Options' },
  Binarium: { sublabel: '60s Turbo & Classic Options', keywords: 'br turbo classic', group: 'Binary & Digital Options' },
  RaceOption: { sublabel: 'Turbo 60s · Crypto Funding', keywords: 'ro 60s turbo', group: 'Binary & Digital Options' },
  IQCent: { sublabel: 'Cent Binary & Copy Trading', keywords: 'ic cent copy trade', group: 'Binary & Digital Options' },
  CloseOption: { sublabel: 'Binary Options · Classic', keywords: 'co paypal classic', group: 'Binary & Digital Options' },
  Nadex: { sublabel: 'US CFTC-Regulated Exchange', keywords: 'nx regulated us binary', group: 'Binary & Digital Options' },
  Finmax: { sublabel: 'Multi-Expiry Binary & CFD', keywords: 'fm binary cfd', group: 'Binary & Digital Options' },
  'Spectre.ai': { sublabel: 'No-Deposit DeFi Options', keywords: 'sp blockchain api', group: 'Binary & Digital Options' },
  BinaryCent: { sublabel: '60s Turbo & Copy Options', keywords: 'bc micro cent copy', group: 'Binary & Digital Options' },
  VideForex: { sublabel: '24/7 Turbo & Video Support', keywords: 'vf 24/7 turbo', group: 'Binary & Digital Options' },
  Bubinga: { sublabel: 'Turbo & Classic High/Low', keywords: 'bb turbo japan global', group: 'Binary & Digital Options' },
  Alpari: { sublabel: 'Fix-Contracts & Forex', keywords: 'al fix contracts', group: 'Forex & ECN Brokers' },
  Exness: { sublabel: 'MT4/MT5 · Raw Zero & Instant Payout', keywords: 'exness en raw cent leverage mt4 mt5', group: 'Forex & ECN Brokers' },
  FBS: { sublabel: 'MT4/MT5 · Cent, ECN & Copy Trade', keywords: 'fbs fb cent ecn copy mt4 mt5', group: 'Forex & ECN Brokers' },
  InstaForex: { sublabel: 'MT4/MT5 · InstaCopy & PAMM', keywords: 'instaforex if instatrader pamm copy mt4 mt5', group: 'Forex & ECN Brokers' },
  'FP Markets': { sublabel: 'Raw ECN · MT4/MT5/cTrader · 0.0 Pips', keywords: 'fp markets fpm ecn ctrader scalping mt4 mt5', group: 'Forex & ECN Brokers' },
  Pepperstone: { sublabel: 'Tier-1 FCA/ASIC · MT4/MT5/TradingView', keywords: 'pepperstone ps razor ecn ctrader tradingview', group: 'Forex & ECN Brokers' },
  Other: { sublabel: 'Custom Binary / FX Broker', keywords: 'fx custom broker', group: 'Custom' },
};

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
        sublabel: BROKER_META[b].sublabel,
        group: BROKER_META[b].group,
        keywords: `${b} ${BROKER_META[b].keywords}`,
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

          {/* 2. Broker (Custom Searchable Dropdown with Icons) */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              Broker
            </label>
            <CustomSelect
              value={settings.broker}
              options={brokerOptions}
              onChange={(broker) => updateSettings({ broker })}
              title="Select Broker"
              searchable
              searchPlaceholder="Search broker (Quotex, Exness, Pepperstone)..."
              menuWidthClass="min-w-[285px]"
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
