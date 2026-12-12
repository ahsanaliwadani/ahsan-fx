import React, { useMemo, useState } from 'react';
import { Bell, Palette, RotateCcw, ShieldCheck, Sliders, Volume2, VolumeX } from 'lucide-react';
import { requestBrowserNotificationPermission } from '../services/alerts';
import { useAnalyzerStore } from '../store/useAnalyzerStore';
import { ThemePreset, Timeframe } from '../types/trading';
import { ThemeIcon, TimeframeIcon } from './AssetIcons';
import { CustomSelect, CustomSelectOption } from './CustomSelect';

export const SettingsView: React.FC = () => {
  const settings = useAnalyzerStore((s) => s.settings);
  const updateSettings = useAnalyzerStore((s) => s.updateSettings);
  const updateIndicatorParams = useAnalyzerStore((s) => s.updateIndicatorParams);
  const updateRiskSettings = useAnalyzerStore((s) => s.updateRiskSettings);
  const resetIndicatorDefaults = useAnalyzerStore((s) => s.resetIndicatorDefaults);
  const timeframe = useAnalyzerStore((s) => s.timeframe);
  const setTimeframe = useAnalyzerStore((s) => s.setTimeframe);

  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const p = settings.indicatorParams;

  const timeframeOptions = useMemo<CustomSelectOption<Timeframe>[]>(
    () => [
      { value: '5s', label: '5s (Turbo)', sublabel: 'Ultra-fast scalp', icon: <TimeframeIcon tf="5s" /> },
      { value: '30s', label: '30s (Turbo)', sublabel: 'Fast momentum', icon: <TimeframeIcon tf="30s" /> },
      { value: '1m', label: '1m Standard', sublabel: 'Primary timeframe', icon: <TimeframeIcon tf="1m" /> },
      { value: '5m', label: '5m Swing', sublabel: 'Smoother structure', icon: <TimeframeIcon tf="5m" /> },
      { value: '15m', label: '15m Macro', sublabel: 'Higher TF bias', icon: <TimeframeIcon tf="15m" /> },
    ],
    []
  );

  const themeOptions = useMemo<CustomSelectOption<ThemePreset>[]>(
    () => [
      { value: 'navy', label: 'Deep Navy', sublabel: 'Signature dark slate', icon: <ThemeIcon theme="navy" /> },
      { value: 'obsidian', label: 'Obsidian Black', sublabel: 'AMOLED high contrast', icon: <ThemeIcon theme="obsidian" /> },
    ],
    []
  );

  const handleEnableBrowserAlerts = async () => {
    const next = !settings.browserAlerts;
    if (next) {
      const perm = await requestBrowserNotificationPermission();
      setNotifStatus(`Permission: ${perm}`);
      if (perm === 'granted') {
        updateSettings({ browserAlerts: true });
      }
    } else {
      updateSettings({ browserAlerts: false });
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#0B1221]/90 border border-slate-800 rounded-2xl p-4 sm:p-5">
        <h1 className="font-display font-bold text-lg sm:text-xl text-[#F8FAFC]">
          Ahsan FX Settings
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Configure candle-close window (10–15s), indicator parameters, risk limits, and terminal theme.
        </p>
      </div>

      {/* Alerts, Timing & Theme */}
      <div className="bg-[#0B1221]/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <Bell className="w-4 h-4 text-[#22C55E]" />
          <span>Timeframe, Alerts &amp; Theme</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1.5">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-slate-500" />
              <span>Timeframe</span>
            </span>
            <CustomSelect
              value={timeframe}
              options={timeframeOptions}
              onChange={setTimeframe}
              title="Select Timeframe"
              menuWidthClass="min-w-[220px]"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-slate-500" />
              <span>Theme</span>
            </span>
            <CustomSelect
              value={settings.theme}
              options={themeOptions}
              onChange={(theme) => updateSettings({ theme })}
              title="Select Theme"
              menuWidthClass="min-w-[220px]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-xs pt-3 border-t border-slate-800/80">
          <div>
            <span className="text-slate-200 font-medium block">Entry Signal Window (10–15s)</span>
            <span className="text-slate-400">
              Signals fire in the last {settings.nearCloseSeconds}s before candle close
            </span>
          </div>
          <input
            type="number"
            min={10}
            max={15}
            value={settings.nearCloseSeconds}
            onChange={(e) =>
              updateSettings({
                nearCloseSeconds: Math.max(10, Math.min(15, Number(e.target.value) || 15)),
              })
            }
            className="w-20 min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2 py-1 font-mono-num text-center text-slate-100"
          />
        </div>

        <div className="flex items-center justify-between gap-4 text-xs">
          <span className="text-slate-200 flex items-center gap-2">
            {settings.soundAlerts ? (
              <Volume2 className="w-4 h-4 text-[#22C55E]" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
            <span>Sound Alert on Strong Signal</span>
          </span>
          <button
            type="button"
            onClick={() => updateSettings({ soundAlerts: !settings.soundAlerts })}
            className={`min-h-[44px] sm:min-h-[36px] min-w-[72px] px-4 py-1.5 rounded-xl font-mono-num font-semibold border cursor-pointer transition-colors ${
              settings.soundAlerts
                ? 'bg-emerald-500/20 border-emerald-500/40 text-[#22C55E]'
                : 'bg-[#060B16] border-slate-700 text-slate-400'
            }`}
          >
            {settings.soundAlerts ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 text-xs">
          <div>
            <span className="text-slate-200 block">Browser Notification Alert</span>
            {notifStatus && <span className="text-[11px] text-slate-400">{notifStatus}</span>}
          </div>
          <button
            type="button"
            onClick={() => void handleEnableBrowserAlerts()}
            className={`min-h-[44px] sm:min-h-[36px] min-w-[72px] px-4 py-1.5 rounded-xl font-mono-num font-semibold border cursor-pointer transition-colors ${
              settings.browserAlerts
                ? 'bg-emerald-500/20 border-emerald-500/40 text-[#22C55E]'
                : 'bg-[#060B16] border-slate-700 text-slate-400'
            }`}
          >
            {settings.browserAlerts ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Indicator Parameters + Risk Limits (2-col on Desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#0B1221]/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
              <Sliders className="w-4 h-4 text-amber-400" />
              <span>Indicator Parameters</span>
            </div>
            <button
              type="button"
              onClick={resetIndicatorDefaults}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800/60 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">EMA Fast</span>
              <input
                type="number"
                min={3}
                max={30}
                value={p.emaFast}
                onChange={(e) => updateIndicatorParams({ emaFast: Number(e.target.value) || 9 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">EMA Mid</span>
              <input
                type="number"
                min={10}
                max={60}
                value={p.emaMid}
                onChange={(e) => updateIndicatorParams({ emaMid: Number(e.target.value) || 21 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">EMA Slow</span>
              <input
                type="number"
                min={25}
                max={120}
                value={p.emaSlow}
                onChange={(e) => updateIndicatorParams({ emaSlow: Number(e.target.value) || 50 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">EMA Macro</span>
              <input
                type="number"
                min={100}
                max={300}
                value={p.emaMacro}
                onChange={(e) => updateIndicatorParams({ emaMacro: Number(e.target.value) || 200 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">RSI Period</span>
              <input
                type="number"
                min={5}
                max={30}
                value={p.rsiPeriod}
                onChange={(e) => updateIndicatorParams({ rsiPeriod: Number(e.target.value) || 14 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">ADX Min Trend</span>
              <input
                type="number"
                min={10}
                max={40}
                value={p.adxMinTrend}
                onChange={(e) => updateIndicatorParams({ adxMinTrend: Number(e.target.value) || 20 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Bollinger</span>
              <input
                type="number"
                min={10}
                max={40}
                value={p.bbPeriod}
                onChange={(e) => updateIndicatorParams({ bbPeriod: Number(e.target.value) || 20 })}
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Payout (%)</span>
              <input
                type="number"
                min={60}
                max={95}
                value={Math.round(p.payoutRate * 100)}
                onChange={(e) =>
                  updateIndicatorParams({
                    payoutRate: Math.max(0.6, Math.min(0.95, (Number(e.target.value) || 85) / 100)),
                  })
                }
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
          </div>
        </div>

        <div className="bg-[#0B1221]/90 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
            <span>Risk Management Limits (Fixed Fractional Only)</span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Account Balance ($)</span>
              <input
                type="number"
                min={10}
                step={50}
                value={settings.risk.accountBalance}
                onChange={(e) =>
                  updateRiskSettings({ accountBalance: Math.max(10, Number(e.target.value) || 100) })
                }
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Stake Risk / Trade (%)</span>
              <input
                type="number"
                min={0.5}
                max={5}
                step={0.25}
                value={settings.risk.riskPctPerTrade}
                onChange={(e) =>
                  updateRiskSettings({
                    riskPctPerTrade: Math.max(0.25, Math.min(5, Number(e.target.value) || 1.5)),
                  })
                }
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Daily Loss Limit (%)</span>
              <input
                type="number"
                min={1}
                max={25}
                step={0.5}
                value={settings.risk.dailyLossLimitPct}
                onChange={(e) =>
                  updateRiskSettings({ dailyLossLimitPct: Math.max(1, Number(e.target.value) || 5) })
                }
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Max Trades / Day</span>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                value={settings.risk.maxTradesPerDay}
                onChange={(e) =>
                  updateRiskSettings({ maxTradesPerDay: Math.max(1, Number(e.target.value) || 8) })
                }
                className="w-full min-h-[44px] sm:min-h-[38px] bg-[#060B16] border border-slate-800 rounded-xl px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
