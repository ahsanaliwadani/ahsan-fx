import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Play, Plus, Search, Sparkles, Square } from 'lucide-react';
import { CORE_PAIRS, getPairDefinition } from '../engine/constants';
import { DiscoveredSymbolItem, searchExchangeUsdtSymbols } from '../services/marketFeed';
import { useSignalDeskStore } from '../store/useSignalDeskStore';
import { BrokerOption, ExpiryOption, MarketMode, RiskPreset } from '../types/trading';

const EXPIRIES: ExpiryOption[] = ['1m', '2m', '3m', '5m'];
const BROKERS: BrokerOption[] = ['Quotex', 'Pocket Option'];
const RISK_OPTIONS: Array<{ value: RiskPreset; label: string; minStr: number }> = [
  { value: 'CONSERVATIVE', label: 'Conservative (min 80)', minStr: 80 },
  { value: 'MODERATE', label: 'Moderate (min 70)', minStr: 70 },
  { value: 'AGGRESSIVE', label: 'Aggressive (min 60)', minStr: 60 },
];

export const SetupControlBar: React.FC = () => {
  const marketMode = useSignalDeskStore((s) => s.marketMode);
  const setMarketMode = useSignalDeskStore((s) => s.setMarketMode);
  const broker = useSignalDeskStore((s) => s.broker);
  const setBroker = useSignalDeskStore((s) => s.setBroker);
  const selectedPairId = useSignalDeskStore((s) => s.selectedPairId);
  const customPairs = useSignalDeskStore((s) => s.customPairs);
  const selectPair = useSignalDeskStore((s) => s.selectPair);
  const addCustomPair = useSignalDeskStore((s) => s.addCustomPair);
  const expiry = useSignalDeskStore((s) => s.expiry);
  const setExpiry = useSignalDeskStore((s) => s.setExpiry);
  const riskPreset = useSignalDeskStore((s) => s.riskPreset);
  const setRiskPreset = useSignalDeskStore((s) => s.setRiskPreset);
  const engineRunning = useSignalDeskStore((s) => s.engineRunning);
  const toggleEngine = useSignalDeskStore((s) => s.toggleEngine);
  const validationByPair = useSignalDeskStore((s) => s.validationByPair);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [remoteSymbols, setRemoteSymbols] = useState<DiscoveredSymbolItem[]>([]);
  const [addingError, setAddingError] = useState<string | null>(null);
  const [addingBusy, setAddingBusy] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const allLocalPairs = useMemo(() => [...CORE_PAIRS, ...customPairs], [customPairs]);
  const activePair = getPairDefinition(selectedPairId, customPairs);
  const report = validationByPair[selectedPairId];
  const smartExpiry = report?.bestExpirySuggestion;

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const items = await searchExchangeUsdtSymbols(searchTerm);
      if (!cancelled) setRemoteSymbols(items);
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dropdownOpen, searchTerm]);

  const filteredLocal = useMemo(() => {
    const q = searchTerm.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!q) return allLocalPairs;
    return allLocalPairs.filter((p) => p.id.includes(q) || p.baseAsset.includes(q));
  }, [allLocalPairs, searchTerm]);

  const extraRemote = useMemo(() => {
    const localIds = new Set(allLocalPairs.map((p) => p.id));
    return remoteSymbols.filter((r) => !localIds.has(r.symbol)).slice(0, 12);
  }, [allLocalPairs, remoteSymbols]);

  const handleSelectCustom = async (symbol: string) => {
    setAddingError(null);
    setAddingBusy(true);
    const res = await addCustomPair(symbol);
    setAddingBusy(false);
    if (res.ok) {
      setDropdownOpen(false);
      setSearchTerm('');
    } else {
      setAddingError(res.error ?? 'Could not load symbol');
    }
  };

  return (
    <section className="space-y-2.5">
      <div className="bg-[#0B1221] border border-slate-800 rounded-xl p-3 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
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
                  onClick={() => setMarketMode(mode)}
                  className={`py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                    marketMode === mode
                      ? 'bg-slate-800 text-[#F8FAFC]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mode === 'LIVE' ? 'Live Feed' : 'OTC Note'}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Broker Label */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              2. Broker Label
            </label>
            <select
              value={broker}
              onChange={(e) => setBroker(e.target.value as BrokerOption)}
              className="w-full h-[38px] bg-[#060B16] border border-slate-800 rounded-lg px-3 text-xs font-medium text-[#F8FAFC] focus:outline-none focus:border-emerald-500/60"
            >
              {BROKERS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Searchable Pair Dropdown (supports ANY USDT pair) */}
          <div className="relative" ref={dropdownRef}>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              3. Pair (Any *USDT)
            </label>
            <button
              type="button"
              onClick={() => setDropdownOpen((o) => !o)}
              className="w-full h-[38px] bg-[#060B16] border border-slate-800 hover:border-slate-700 rounded-lg px-3 flex items-center justify-between text-xs font-mono-num text-[#F8FAFC] cursor-pointer"
            >
              <span className="truncate font-semibold">{activePair.symbol}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 right-0 mt-1.5 z-50 bg-[#0B1221] border border-slate-700 rounded-xl shadow-2xl overflow-hidden min-w-[260px]">
                <div className="p-2 border-b border-slate-800">
                  <div className="flex items-center gap-2 bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5">
                    <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => {
                        setSearchTerm(e.target.value);
                        setAddingError(null);
                      }}
                      placeholder="Search BTC, PAXG, AVAXUSDT..."
                      className="w-full bg-transparent text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none"
                      autoFocus
                    />
                  </div>
                  {addingError && (
                    <p className="mt-1.5 text-[11px] text-rose-400">{addingError}</p>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/50">
                  {filteredLocal.map((pair) => (
                    <button
                      key={pair.id}
                      type="button"
                      onClick={() => {
                        selectPair(pair.id);
                        setDropdownOpen(false);
                        setSearchTerm('');
                      }}
                      className={`w-full px-3 py-2 flex items-center justify-between text-left text-xs hover:bg-slate-800/60 cursor-pointer ${
                        pair.id === selectedPairId ? 'bg-emerald-500/10 text-emerald-300' : 'text-slate-200'
                      }`}
                    >
                      <span className="font-mono-num font-semibold">{pair.symbol}</span>
                      <span className="text-[10px] text-slate-400">
                        {pair.note ? pair.note : pair.isCore ? 'Core' : 'Added'}
                      </span>
                    </button>
                  ))}

                  {extraRemote.map((item) => (
                    <button
                      key={item.symbol}
                      type="button"
                      disabled={addingBusy}
                      onClick={() => void handleSelectCustom(item.symbol)}
                      className="w-full px-3 py-2 flex items-center justify-between text-left text-xs text-slate-300 hover:bg-slate-800/60 cursor-pointer"
                    >
                      <span className="font-mono-num">
                        {item.baseAsset}/{item.quoteAsset}
                      </span>
                      <span className="text-[10px] text-emerald-400 flex items-center gap-1">
                        <Plus className="w-3 h-3" /> Load ({item.source})
                      </span>
                    </button>
                  ))}

                  {searchTerm.trim().length >= 3 && (
                    <button
                      type="button"
                      disabled={addingBusy}
                      onClick={() => void handleSelectCustom(searchTerm)}
                      className="w-full px-3 py-2.5 flex items-center justify-between text-left text-xs text-emerald-300 bg-emerald-500/5 hover:bg-emerald-500/15 cursor-pointer"
                    >
                      <span className="font-mono-num">
                        {addingBusy
                          ? 'Checking exchange...'
                          : `Fetch "${searchTerm.toUpperCase().replace(/[^A-Z0-9]/g, '')}"`}
                      </span>
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 4. Expiry + Smart Suggestion */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                4. Expiry
              </label>
              {smartExpiry && (
                <button
                  type="button"
                  onClick={() => setExpiry(smartExpiry)}
                  title="Apply ATR + out-of-sample optimal expiry"
                  className="text-[10px] font-mono-num text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-2.5 h-2.5" />
                  Best: {smartExpiry}
                </button>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1 bg-[#060B16] p-1 rounded-lg border border-slate-800">
              {EXPIRIES.map((exp) => (
                <button
                  key={exp}
                  type="button"
                  onClick={() => setExpiry(exp)}
                  className={`py-1.5 rounded text-xs font-mono-num transition-colors cursor-pointer ${
                    expiry === exp
                      ? 'bg-emerald-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {exp}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Risk Level */}
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
              5. Risk Filter
            </label>
            <select
              value={riskPreset}
              onChange={(e) => setRiskPreset(e.target.value as RiskPreset)}
              className="w-full h-[38px] bg-[#060B16] border border-slate-800 rounded-lg px-3 text-xs font-medium text-[#F8FAFC] focus:outline-none focus:border-emerald-500/60"
            >
              {RISK_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 6. Big START / STOP button */}
          <div>
            <button
              type="button"
              onClick={toggleEngine}
              className={`w-full h-[38px] rounded-lg font-display font-bold text-xs tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                engineRunning
                  ? 'bg-rose-500/15 border border-rose-500/50 text-rose-300 hover:bg-rose-500/25'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
            >
              {engineRunning ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  STOP ENGINE
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  START ENGINE
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {marketMode === 'OTC' && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 flex items-start gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong>OTC Notice:</strong> OTC prices are broker-quoted ({broker}) and cannot be fetched externally.
            SignalDesk AI analyzes the matching real exchange feed ({activePair.symbol}). OTC prices may differ from
            live market — any signal is an approximation.
          </span>
        </div>
      )}
    </section>
  );
};
