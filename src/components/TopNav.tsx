import React from 'react';
import {
  Bot,
  CandlestickChart,
  Loader2,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAnalyzerStore } from '../store/useAnalyzerStore';
import { ActiveTab } from '../types/trading';

const AhsanFxLogoSvg: React.FC = () => (
  <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true" className="shrink-0">
    <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" fill="#0B1526" stroke="#1E293B" strokeWidth="1.5" />
    <path d="M9 22V14" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" />
    <rect x="7.2" y="15.5" width="3.6" height="5" rx="1" fill="#EF4444" />
    <path d="M16 21V9" stroke="#22C55E" strokeWidth="2" strokeLinecap="round" />
    <rect x="14.2" y="11" width="3.6" height="8" rx="1" fill="#22C55E" />
    <path d="M23 18V7" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
    <rect x="21.2" y="9" width="3.6" height="7" rx="1" fill="#38BDF8" />
    <path
      d="M6.5 24.5L13.5 17.5L18.5 19.5L25.5 9.5"
      stroke="#22C55E"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const TopNav: React.FC = () => {
  const activeTab = useAnalyzerStore((s) => s.activeTab);
  const setActiveTab = useAnalyzerStore((s) => s.setActiveTab);
  const settings = useAnalyzerStore((s) => s.settings);
  const updateSettings = useAnalyzerStore((s) => s.updateSettings);
  const feedSourceByPair = useAnalyzerStore((s) => s.feedSourceByPair);
  const selectedPairId = useAnalyzerStore((s) => s.selectedPairId);
  const binanceWsConnected = useAnalyzerStore((s) => s.binanceWsConnected);

  const activeSource = feedSourceByPair[selectedPairId] ?? 'LOADING';
  const isError = activeSource === 'ERROR';
  const isLoading = activeSource === 'LOADING';

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'bot', label: 'Bot Terminal', icon: <Bot className="w-4 h-4" /> },
    { id: 'chart', label: 'Live Chart', icon: <CandlestickChart className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <SlidersHorizontal className="w-4 h-4" /> },
  ];

  const feedLabel = isError
    ? 'NETWORK ERROR'
    : isLoading
      ? 'CONNECTING'
      : activeSource === 'TWELVE_DATA'
        ? 'TWELVE DATA'
        : activeSource === 'LIVE_FOREX'
          ? 'LIVE FOREX'
          : binanceWsConnected
            ? 'BINANCE LIVE'
            : 'BINANCE REST';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060B16]/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Custom SVG Brand Emblem + Single-line Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('bot')}
          className="flex items-center gap-2.5 min-h-[44px] font-display font-bold text-base tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0 cursor-pointer hover:text-[#22C55E] transition-colors"
        >
          <AhsanFxLogoSvg />
          <span>Ahsan FX</span>
        </button>

        {/* Zone 2: Clean Single-Line Navigation Links with Icons */}
        <nav className="hidden md:flex items-center gap-6">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'border-[#22C55E] text-[#F8FAFC]'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Live Feed Status + Audio Action */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <span
            className={`inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-mono-num font-semibold whitespace-nowrap ${
              isError ? 'text-[#EF4444]' : isLoading ? 'text-slate-400' : 'text-[#22C55E]'
            }`}
          >
            {isError ? (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            ) : isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Wifi className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden sm:inline">{feedLabel}</span>
          </span>

          <button
            type="button"
            onClick={() => updateSettings({ soundAlerts: !settings.soundAlerts })}
            title={settings.soundAlerts ? 'Mute sound alerts' : 'Enable sound alerts'}
            aria-label={settings.soundAlerts ? 'Mute sound alerts' : 'Enable sound alerts'}
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-900 transition-colors cursor-pointer"
          >
            {settings.soundAlerts ? (
              <Volume2 className="w-4 h-4 text-[#22C55E]" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};

export const MobileBottomNav: React.FC = () => {
  const activeTab = useAnalyzerStore((s) => s.activeTab);
  const setActiveTab = useAnalyzerStore((s) => s.setActiveTab);

  const items: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'bot', label: 'Bot', icon: <Bot className="w-5 h-5" /> },
    { id: 'chart', label: 'Chart', icon: <CandlestickChart className="w-5 h-5" /> },
    {
      id: 'settings',
      label: 'Settings',
      icon: <SlidersHorizontal className="w-5 h-5" />,
    },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-800/90 bg-[#060B16]/95 backdrop-blur-md grid grid-cols-3 h-14">
      {items.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] text-[11px] font-medium cursor-pointer border-t-2 transition-colors ${
              active ? 'border-[#22C55E] text-[#22C55E]' : 'border-transparent text-slate-400'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
