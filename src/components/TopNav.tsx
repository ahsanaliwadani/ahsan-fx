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

const AhsanFxLogo: React.FC = () => (
  <img
    src="/ahsan-fx-logo.png"
    alt="Ahsan FX Logo"
    width={30}
    height={30}
    className="w-[30px] h-[30px] rounded-full object-cover ring-1 ring-amber-400/55 shadow-[0_0_12px_rgba(245,158,11,0.28)] shrink-0"
  />
);

export const TopNav: React.FC = () => {
  const activeTab = useAnalyzerStore((s) => s.activeTab);
  const setActiveTab = useAnalyzerStore((s) => s.setActiveTab);
  const settings = useAnalyzerStore((s) => s.settings);
  const updateSettings = useAnalyzerStore((s) => s.updateSettings);
  const feedSourceByPair = useAnalyzerStore((s) => s.feedSourceByPair);
  const selectedPairId = useAnalyzerStore((s) => s.selectedPairId);

  const activeSource = feedSourceByPair[selectedPairId] ?? 'LOADING';
  const isError = activeSource === 'ERROR';
  const isLoading = activeSource === 'LOADING';

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'bot', label: 'Bot Terminal', icon: <Bot className="w-4 h-4" /> },
    { id: 'chart', label: 'Live Chart', icon: <CandlestickChart className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <SlidersHorizontal className="w-4 h-4" /> },
  ];

  const feedLabel = isError ? 'NETWORK ERROR' : isLoading ? 'CONNECTING' : 'LIVE';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060B16]/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Official Ahsan FX Brand Emblem + Single-line Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('bot')}
          className="flex items-center gap-2.5 min-h-[44px] font-display font-bold text-base tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0 cursor-pointer hover:text-[#22C55E] transition-colors"
        >
          <AhsanFxLogo />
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
