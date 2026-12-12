export interface BacktestResult {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  maxDrawdown: number;
  profitFactor: number;
  equityCurve: number[];
  trades: any[];
}

export function runStrategyBacktest(..._args: any[]): BacktestResult {
  return {
    totalTrades: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    netPnl: 0,
    maxDrawdown: 0,
    profitFactor: 0,
    equityCurve: [],
    trades: [],
  };
}

export default { runStrategyBacktest };
