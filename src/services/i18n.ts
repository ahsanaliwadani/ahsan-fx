const EN_STRINGS: Record<string, string> = {
  brandTitle: 'Ahsan FX',
  brandSubtitle: 'Live Forex & Crypto Trading Terminal',
  navSettings: 'Settings',
  stopTradingToday: 'Stop Trading Today',
  stopTradingDesc: 'Daily loss limit or max trades reached. Wait for the next trading day.',
  strengthExplain:
    'Ahsan FX Strength (0–100) measures multi-timeframe technical indicator confluence — it is not a guaranteed win rate. Break-even at 85% payout is 54.1%.',
  bestPairTitle: 'Top Setup Right Now',
  settingsHeading: 'Ahsan FX Settings',
  otcNotice:
    'OTC Mode Note: Broker OTC quotes differ from live interbank/exchange prices. Ahsan FX analyzes real live market feeds for reference only.',
  footerDisclaimer:
    'Ahsan FX — Educational market analysis terminal. Binary options carry high financial risk; never trade funds you cannot afford to lose.',
};

export function t(_lang: string, key: string): string {
  return EN_STRINGS[key] ?? key;
}

export default { t };
