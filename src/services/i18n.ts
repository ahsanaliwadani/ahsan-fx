const LABELS: Record<string, string> = {
  stopTradingToday: 'Stop Trading Today',
  stopTradingDesc: 'Daily risk or session limit reached.',
  strengthExplain: 'Currency Strength Explanation',
  bestPairTitle: 'Best Pair Setup',
  settingsHeading: 'Settings',
};

function formatKey(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (ch) => ch.toUpperCase())
    .trim();
}

export function t(_lang: string, key: string): string {
  return LABELS[key] ?? formatKey(key);
}

export default { t };
