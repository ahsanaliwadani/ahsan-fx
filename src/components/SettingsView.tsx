import React, { useState } from 'react';
import { Bell, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import { requestBrowserNotificationPermission } from '../services/alerts';
import { t } from '../services/i18n';
import { useAnalyzerStore } from '../store/useAnalyzerStore';
import { ThemePreset } from '../types/trading';

export const SettingsView: React.FC = () => {
  const settings = useAnalyzerStore((s) => s.settings);
  const updateSettings = useAnalyzerStore((s) => s.updateSettings);
  const updateIndicatorParams = useAnalyzerStore((s) => s.updateIndicatorParams);
  const updateRiskSettings = useAnalyzerStore((s) => s.updateRiskSettings);
  const resetIndicatorDefaults = useAnalyzerStore((s) => s.resetIndicatorDefaults);
  const timeframe = useAnalyzerStore((s) => s.timeframe);
  const setTimeframe = useAnalyzerStore((s) => s.setTimeframe);

  const [notifStatus, setNotifStatus] = useState<string | null>(null);
  const lang = settings.language;
  const p = settings.indicatorParams;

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
      <div className="bg-[#0B1221]/85 backdrop-blur-md border border-slate-800 rounded-xl p-4">
        <h1 className="font-display font-bold text-lg text-[#F8FAFC]">{t(lang, 'settingsHeading')}</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure candle-close trigger window (10–15s), indicator parameters, risk limits, language (English/Urdu), and terminal theme.
        </p>
      </div>

      {/* Alerts, Timing, Language & Theme */}
      <div className="bg-[#0B1221]/85 backdrop-blur-md border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
          <Bell className="w-4 h-4 text-[#22C55E]" />
          <span>Timeframe, Alerts, Language &amp; Theme</span>
        </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Timeframe</span>
              <select
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value as '5s' | '30s' | '1m' | '5m' | '15m')}
                className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2 py-1.5 text-slate-100"
              >
                <option value="5s">5s (Turbo)</option>
                <option value="30s">30s (Turbo)</option>
                <option value="1m">1m</option>
                <option value="5m">5m</option>
                <option value="15m">15m</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Language</span>
              <select
                value={settings.language}
                onChange={(e) => updateSettings({ language: e.target.value as 'en' | 'ur' })}
                className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2 py-1.5 text-slate-100"
              >
                <option value="en">English</option>
                <option value="ur">Urdu (اردو)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Theme</span>
              <select
                value={settings.theme}
                onChange={(e) => updateSettings({ theme: e.target.value as ThemePreset })}
                className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2 py-1.5 text-slate-100"
              >
                <option value="navy">Deep Navy</option>
                <option value="obsidian">Obsidian Black</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-800/80">
            <div>
              <span className="text-slate-200 font-medium block">Entry Signal Window (10–15s)</span>
              <span className="text-slate-500">Signals fire in the last {settings.nearCloseSeconds}s before candle close</span>
            </div>
            <input
              type="number"
              min={10}
              max={15}
              value={settings.nearCloseSeconds}
              onChange={(e) =>
                updateSettings({ nearCloseSeconds: Math.max(10, Math.min(15, Number(e.target.value) || 15)) })
              }
              className="w-16 bg-[#060B16] border border-slate-800 rounded px-2 py-1 font-mono-num text-center text-slate-100"
            />
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-200">Sound Alert on Strong Signal</span>
            <button
              type="button"
              onClick={() => updateSettings({ soundAlerts: !settings.soundAlerts })}
              className={`px-3 py-1 rounded-lg font-mono-num font-semibold border cursor-pointer ${
                settings.soundAlerts
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-[#22C55E]'
                  : 'bg-[#060B16] border-slate-700 text-slate-400'
              }`}
            >
              {settings.soundAlerts ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex items-center justify-between text-xs">
            <div>
              <span className="text-slate-200 block">Browser Notification Alert</span>
              {notifStatus && <span className="text-[11px] text-slate-400">{notifStatus}</span>}
            </div>
            <button
              type="button"
              onClick={() => void handleEnableBrowserAlerts()}
              className={`px-3 py-1 rounded-lg font-mono-num font-semibold border cursor-pointer ${
                settings.browserAlerts
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-[#22C55E]'
                  : 'bg-[#060B16] border-slate-700 text-slate-400'
              }`}
            >
              {settings.browserAlerts ? 'ON' : 'OFF'}
            </button>
          </div>
      </div>

      {/* Indicator Parameters */}
      <div className="bg-[#0B1221]/85 backdrop-blur-md border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <Sliders className="w-4 h-4 text-amber-400" />
            <span>Indicator Parameters</span>
          </div>
          <button
            type="button"
            onClick={resetIndicatorDefaults}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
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
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Bollinger Period</span>
            <input
              type="number"
              min={10}
              max={40}
              value={p.bbPeriod}
              onChange={(e) => updateIndicatorParams({ bbPeriod: Number(e.target.value) || 20 })}
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Assumed Payout (%)</span>
            <input
              type="number"
              min={60}
              max={95}
              value={Math.round(p.payoutRate * 100)}
              onChange={(e) =>
                updateIndicatorParams({ payoutRate: Math.max(0.6, Math.min(0.95, (Number(e.target.value) || 85) / 100)) })
              }
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
            />
          </label>
        </div>
      </div>

      {/* Risk Limits */}
      <div className="bg-[#0B1221]/85 backdrop-blur-md border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
            <span>Risk Management Limits (Fixed Fractional Only — No Martingale)</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">Account Balance ($)</span>
            <input
              type="number"
              min={10}
              step={50}
              value={settings.risk.accountBalance}
              onChange={(e) => updateRiskSettings({ accountBalance: Math.max(10, Number(e.target.value) || 100) })}
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
                updateRiskSettings({ riskPctPerTrade: Math.max(0.25, Math.min(5, Number(e.target.value) || 1.5)) })
              }
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              onChange={(e) => updateRiskSettings({ dailyLossLimitPct: Math.max(1, Number(e.target.value) || 5) })}
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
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
              onChange={(e) => updateRiskSettings({ maxTradesPerDay: Math.max(1, Number(e.target.value) || 8) })}
              className="w-full bg-[#060B16] border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
