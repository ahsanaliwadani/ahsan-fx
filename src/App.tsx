import React, { useEffect, useState } from 'react';
import { MobileBottomNav, TopNav } from './components/TopNav';
import { BotWorkspace } from './components/BotWorkspace';
import { SetupControlBar } from './components/SetupControlBar';
import { TerminalChart } from './components/TerminalChart';
import { SettingsView } from './components/SettingsView';
import { timeframeSeconds } from './services/demoFeed';
import { createBinanceCryptoStream } from './services/marketFeed';
import { useAnalyzerStore } from './store/useAnalyzerStore';

export function App() {
  const activeTab = useAnalyzerStore((s) => s.activeTab);
  const timeframe = useAnalyzerStore((s) => s.timeframe);
  const settings = useAnalyzerStore((s) => s.settings);
  const initializeMarketData = useAnalyzerStore((s) => s.initializeMarketData);
  const pollSelectedLiveFeed = useAnalyzerStore((s) => s.pollSelectedLiveFeed);
  const applyLivePriceTick = useAnalyzerStore((s) => s.applyLivePriceTick);
  const recomputeAllSignals = useAnalyzerStore((s) => s.recomputeAllSignals);
  const setBinanceWsConnected = useAnalyzerStore((s) => s.setBinanceWsConnected);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const tfSec = timeframeSeconds(timeframe);
  const secondsToClose = tfSec - (Math.floor(nowMs / 1000) % tfSec);

  useEffect(() => {
    void initializeMarketData();
  }, [initializeMarketData]);

  useEffect(() => {
    let lastSignalTick = 0;
    const stop = createBinanceCryptoStream(
      (evt) => {
        applyLivePriceTick(evt.pairId, evt.price, evt.timeSec, evt.timeMs);
        const now = Date.now();
        if (now - lastSignalTick >= 500) {
          lastSignalTick = now;
          const st = useAnalyzerStore.getState();
          if (st.engineRunning || st.activeExpiryWindow) {
            recomputeAllSignals();
          }
        }
      },
      (connected) => setBinanceWsConnected(connected)
    );
    return stop;
  }, [applyLivePriceTick, recomputeAllSignals, setBinanceWsConnected]);

  useEffect(() => {
    const clockTimer = setInterval(() => {
      const currentMs = Date.now();
      setNowMs(currentMs);
      const st = useAnalyzerStore.getState();
      if (st.activeExpiryWindow && currentMs >= st.activeExpiryWindow.endsAtMs) {
        recomputeAllSignals();
      }
    }, 500);

    let pollTick = 0;
    const pollTimer = setInterval(() => {
      pollTick += 1;
      const st = useAnalyzerStore.getState();
      const fastMode = Boolean(st.activeExpiryWindow) || st.settings.expiry === '5s' || st.settings.expiry === '30s';
      if (fastMode || pollTick % 4 === 0) {
        void pollSelectedLiveFeed();
      }
    }, 500);

    return () => {
      clearInterval(clockTimer);
      clearInterval(pollTimer);
    };
  }, [pollSelectedLiveFeed, recomputeAllSignals]);

  const bgClass = settings.theme === 'obsidian' ? 'bg-[#020409]' : 'bg-[#060B16]';

  return (
    <div className={`min-h-screen flex flex-col overflow-x-hidden ${bgClass} text-[#F8FAFC] pb-20 md:pb-0`}>
      <TopNav />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-5">
        {activeTab === 'bot' && <BotWorkspace secondsToClose={secondsToClose} nowMs={nowMs} />}

        {activeTab === 'chart' && (
          <div className="space-y-4">
            <SetupControlBar showCompactStart />
            <TerminalChart secondsToClose={secondsToClose} />
          </div>
        )}

        {activeTab === 'settings' && <SettingsView />}
      </main>

      <footer className="border-t border-slate-800/80 bg-[#050912] py-3 px-4 text-center text-[11px] text-slate-400">
        Ahsan FX — Educational market analysis terminal. Binary options carry high financial risk; never trade funds
        you cannot afford to lose.
      </footer>

      <MobileBottomNav />
    </div>
  );
}

export default App;
