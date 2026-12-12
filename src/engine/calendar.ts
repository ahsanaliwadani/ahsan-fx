import { EconomicEvent, NewsWarning, PairDefinition } from '../types/trading';

export function getNewsRiskStatus(
  pair: PairDefinition,
  nowMs: number,
  customEvents: EconomicEvent[] = []
): NewsWarning {
  if (!Array.isArray(customEvents) || customEvents.length === 0) {
    return {
      blocked: false,
      level: 'NONE',
      eventTitle: null,
      minutesAway: null,
      currency: null,
    };
  }

  const currencies = new Set<string>([
    pair.baseAsset.toUpperCase(),
    pair.quoteAsset.toUpperCase(),
  ]);
  if (currencies.has('USDT')) currencies.add('USD');
  if (currencies.has('PAXG')) currencies.add('USD');

  const nowSec = Math.floor(nowMs / 1000);
  const windowSec = 15 * 60;

  for (const evt of customEvents) {
    if (evt.impact !== 'HIGH') continue;
    const ccy = evt.currency.toUpperCase();
    if (!currencies.has(ccy) && ccy !== 'ALL') continue;
    const diffSec = evt.timeUtc - nowSec;
    if (Math.abs(diffSec) <= windowSec) {
      return {
        blocked: true,
        level: 'HIGH_IMPACT',
        eventTitle: evt.title,
        minutesAway: Math.round(diffSec / 60),
        currency: ccy,
      };
    }
  }

  return {
    blocked: false,
    level: 'NONE',
    eventTitle: null,
    minutesAway: null,
    currency: null,
  };
}
