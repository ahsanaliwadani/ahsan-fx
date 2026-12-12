import { LiveSignalRecord, Candle } from '../types/trading';

export interface PairLiveAccuracy {
  pairId: string;
  totalResolved: number;
  wins: number;
  losses: number;
  overallWinRate: number | null;
  last30Count: number;
  last30WinRate: number | null;
  isAutoPaused: boolean;
}

export interface BucketAccuracy {
  key: string;
  label: string;
  wins: number;
  losses: number;
  total: number;
  winRate: number;
}

export function resolvePendingSignalsWithCandles(
  records: LiveSignalRecord[],
  candlesByPair: Record<string, { '1m'?: Candle[] }>,
  nowSec = Math.floor(Date.now() / 1000)
): { updated: LiveSignalRecord[]; changed: boolean } {
  let changed = false;
  const updated = records.map((rec) => {
    if (rec.status !== 'PENDING') return rec;
    if (nowSec < rec.resolveAt) return rec;

    const pairCandles = candlesByPair[rec.pairId]?.['1m'] ?? [];
    const targetCandle = pairCandles.slice().reverse().find((c) => c.time >= rec.resolveAt) ?? pairCandles[pairCandles.length - 1];

    if (!targetCandle) return rec;

    const resolvePrice = targetCandle.close;
    const isWin = rec.direction === 'UP' ? resolvePrice > rec.entryPrice : resolvePrice < rec.entryPrice;
    changed = true;

    return {
      ...rec,
      status: (isWin ? 'WIN' : 'LOSS') as 'WIN' | 'LOSS',
      resolvePrice,
      resolvedAt: Date.now(),
    };
  });

  return { updated, changed };
}

export function computePairLiveAccuracy(records: LiveSignalRecord[], pairId: string): PairLiveAccuracy {
  const resolved = records.filter((r) => r.pairId === pairId && (r.status === 'WIN' || r.status === 'LOSS'));
  const wins = resolved.filter((r) => r.status === 'WIN').length;
  const losses = resolved.length - wins;
  const overallWinRate = resolved.length > 0 ? Number(((wins / resolved.length) * 100).toFixed(1)) : null;

  const last30 = resolved.slice(-30);
  const last30Wins = last30.filter((r) => r.status === 'WIN').length;
  const last30Count = last30.length;
  const last30WinRate = last30Count > 0 ? Number(((last30Wins / last30Count) * 100).toFixed(1)) : null;
  const isAutoPaused = last30Count >= 10 && last30WinRate !== null && last30WinRate < 52;

  return {
    pairId,
    totalResolved: resolved.length,
    wins,
    losses,
    overallWinRate,
    last30Count,
    last30WinRate,
    isAutoPaused,
  };
}

export function computeLiveAccuracyBreakdowns(records: LiveSignalRecord[]): {
  byPair: PairLiveAccuracy[];
  byHour: BucketAccuracy[];
  byRegime: BucketAccuracy[];
  totalWins: number;
  totalLosses: number;
  overallWinRate: number | null;
} {
  const resolved = records.filter((r) => r.status === 'WIN' || r.status === 'LOSS');
  const totalWins = resolved.filter((r) => r.status === 'WIN').length;
  const totalLosses = resolved.length - totalWins;
  const overallWinRate = resolved.length > 0 ? Number(((totalWins / resolved.length) * 100).toFixed(1)) : null;

  const pairIds = Array.from(new Set(resolved.map((r) => r.pairId)));
  const byPair = pairIds.map((id) => computePairLiveAccuracy(records, id));

  const byHourMap = new Map<number, { wins: number; total: number }>();
  const byRegimeMap = new Map<string, { wins: number; total: number }>();

  for (const r of resolved) {
    const hr = r.hourUtc;
    const hrBucket = byHourMap.get(hr) ?? { wins: 0, total: 0 };
    hrBucket.total++;
    if (r.status === 'WIN') hrBucket.wins++;
    byHourMap.set(hr, hrBucket);

    const reg = r.regime;
    const regBucket = byRegimeMap.get(reg) ?? { wins: 0, total: 0 };
    regBucket.total++;
    if (r.status === 'WIN') regBucket.wins++;
    byRegimeMap.set(reg, regBucket);
  }

  const byHour = Array.from(byHourMap.entries()).map(([hr, b]) => ({
    key: String(hr),
    label: `${hr}:00 UTC`,
    wins: b.wins,
    losses: b.total - b.wins,
    total: b.total,
    winRate: Number(((b.wins / Math.max(1, b.total)) * 100).toFixed(1)),
  }));

  const byRegime = Array.from(byRegimeMap.entries()).map(([reg, b]) => ({
    key: reg,
    label: reg,
    wins: b.wins,
    losses: b.total - b.wins,
    total: b.total,
    winRate: Number(((b.wins / Math.max(1, b.total)) * 100).toFixed(1)),
  }));

  return {
    byPair,
    byHour,
    byRegime,
    totalWins,
    totalLosses,
    overallWinRate,
  };
}
