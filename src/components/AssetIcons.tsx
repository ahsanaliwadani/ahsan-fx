import React from 'react';
import { Clock, Flame, Gauge, Globe, Monitor, Moon, ShieldCheck, Timer, Zap } from 'lucide-react';
import { BrokerChoice, RiskPreset, ThemePreset, Timeframe } from '../types/trading';

const CurrencyFlagSvg: React.FC<{ code: string; size?: number; className?: string }> = ({
  code,
  size = 18,
  className = '',
}) => {
  const c = code.toUpperCase();
  const clipId = `flag-${c}-${size}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`shrink-0 rounded-full ring-1 ring-slate-950 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="12" cy="12" r="11" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {c === 'USD' && (
          <>
            <rect width="24" height="24" fill="#FFFFFF" />
            <rect y="0" width="24" height="3.4" fill="#DC2626" />
            <rect y="6.8" width="24" height="3.4" fill="#DC2626" />
            <rect y="13.6" width="24" height="3.4" fill="#DC2626" />
            <rect y="20.4" width="24" height="3.6" fill="#DC2626" />
            <rect width="12.5" height="13.6" fill="#1D4ED8" />
            <circle cx="4" cy="4.2" r="1" fill="#FFFFFF" />
            <circle cx="8.5" cy="4.2" r="1" fill="#FFFFFF" />
            <circle cx="6.2" cy="7.2" r="1" fill="#FFFFFF" />
            <circle cx="4" cy="10.2" r="1" fill="#FFFFFF" />
            <circle cx="8.5" cy="10.2" r="1" fill="#FFFFFF" />
          </>
        )}
        {c === 'EUR' && (
          <>
            <rect width="24" height="24" fill="#1E3A8A" />
            <circle cx="12" cy="6.2" r="1.1" fill="#FACC15" />
            <circle cx="16.1" cy="7.9" r="1.1" fill="#FACC15" />
            <circle cx="17.8" cy="12" r="1.1" fill="#FACC15" />
            <circle cx="16.1" cy="16.1" r="1.1" fill="#FACC15" />
            <circle cx="12" cy="17.8" r="1.1" fill="#FACC15" />
            <circle cx="7.9" cy="16.1" r="1.1" fill="#FACC15" />
            <circle cx="6.2" cy="12" r="1.1" fill="#FACC15" />
            <circle cx="7.9" cy="7.9" r="1.1" fill="#FACC15" />
          </>
        )}
        {c === 'GBP' && (
          <>
            <rect width="24" height="24" fill="#1E3A8A" />
            <path d="M0 0L24 24M24 0L0 24" stroke="#FFFFFF" strokeWidth="4.2" />
            <path d="M0 0L24 24M24 0L0 24" stroke="#DC2626" strokeWidth="1.8" />
            <path d="M12 0V24M0 12H24" stroke="#FFFFFF" strokeWidth="6" />
            <path d="M12 0V24M0 12H24" stroke="#DC2626" strokeWidth="3.2" />
          </>
        )}
        {c === 'JPY' && (
          <>
            <rect width="24" height="24" fill="#F8FAFC" />
            <circle cx="12" cy="12" r="5.5" fill="#DC2626" />
          </>
        )}
        {c === 'AUD' && (
          <>
            <rect width="24" height="24" fill="#1E3A8A" />
            <rect width="11" height="11" fill="#1D4ED8" />
            <path d="M5.5 0V11M0 5.5H11" stroke="#FFFFFF" strokeWidth="2.8" />
            <path d="M5.5 0V11M0 5.5H11" stroke="#DC2626" strokeWidth="1.4" />
            <circle cx="17" cy="7" r="1.3" fill="#FFFFFF" />
            <circle cx="19.5" cy="12" r="1.1" fill="#FFFFFF" />
            <circle cx="15" cy="15.5" r="1.3" fill="#FFFFFF" />
            <circle cx="18" cy="18.5" r="1" fill="#FFFFFF" />
          </>
        )}
        {c === 'CAD' && (
          <>
            <rect width="24" height="24" fill="#FFFFFF" />
            <rect width="6.5" height="24" fill="#DC2626" />
            <rect x="17.5" width="6.5" height="24" fill="#DC2626" />
            <path d="M12 6.5L13.6 10.5L16.5 10L14.2 12.6L15 15.8L12 14.3L9 15.8L9.8 12.6L7.5 10L10.4 10.5Z" fill="#DC2626" />
          </>
        )}
      </g>
    </svg>
  );
};

export const PairIcon: React.FC<{ pairId: string; size?: number }> = ({ pairId, size = 24 }) => {
  const id = pairId.toUpperCase();

  if (id === 'BTCUSDT') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#F7931A" />
        <path
          d="M14.7 10.9c.7-.5 1.1-1.3.9-2.2-.3-1.2-1.4-1.8-3-1.9V5.2h-1.1v1.5h-.9V5.2H9.5v1.6H7.4v1.1h.9c.4 0 .6.2.6.6v6.9c0 .4-.2.6-.6.6h-.9v1.2h2.1v1.6h1.1v-1.6h.9v1.6h1.1v-1.6c2.1-.1 3.5-.9 3.7-2.6.2-1.2-.4-2.1-1.6-2.5zM10.6 8.1h1.5c1 0 1.6.4 1.6 1.2s-.6 1.2-1.6 1.2h-1.5V8.1zm1.8 6.5h-1.8v-2.7h1.8c1.1 0 1.8.4 1.8 1.4 0 .9-.7 1.3-1.8 1.3z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (id === 'ETHUSDT') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#627EEA" />
        <path d="M12 4.5L7.5 12.1L12 14.8L16.5 12.1L12 4.5Z" fill="#FFFFFF" fillOpacity="0.95" />
        <path d="M12 15.8L7.5 13.1L12 19.5L16.5 13.1L12 15.8Z" fill="#E2E8F0" />
      </svg>
    );
  }

  if (id === 'SOLUSDT') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#0F172A" stroke="#14F195" strokeWidth="1.5" />
        <path d="M7.2 8.2H15.8L17.2 6.8H8.6L7.2 8.2Z" fill="#14F195" />
        <path d="M16.8 11.3H8.2L6.8 12.7H15.4L16.8 11.3Z" fill="#38BDF8" />
        <path d="M7.2 17.2H15.8L17.2 15.8H8.6L7.2 17.2Z" fill="#A855F7" />
      </svg>
    );
  }

  if (id === 'BNBUSDT') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#F3BA2F" />
        <path d="M12 6.2L15.1 9.3L13.8 10.6L12 8.8L10.2 10.6L8.9 9.3L12 6.2Z" fill="#0B1221" />
        <path d="M12 17.8L8.9 14.7L10.2 13.4L12 15.2L13.8 13.4L15.1 14.7L12 17.8Z" fill="#0B1221" />
        <path d="M6.2 12L7.5 10.7L8.8 12L7.5 13.3L6.2 12ZM15.2 12L16.5 10.7L17.8 12L16.5 13.3L15.2 12ZM10.4 12L12 10.4L13.6 12L12 13.6L10.4 12Z" fill="#0B1221" />
      </svg>
    );
  }

  if (id === 'XRPUSDT') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#0EA5E9" />
        <path
          d="M7.2 7.2L10.7 10.7C11.4 11.4 12.6 11.4 13.3 10.7L16.8 7.2M7.2 16.8L10.7 13.3C11.4 12.6 12.6 12.6 13.3 13.3L16.8 16.8"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Forex dual-currency flag pair
  const base = id.slice(0, 3);
  const quote = id.slice(3, 6);
  const flagSize = Math.round(size * 0.72);
  return (
    <span
      className="relative inline-flex items-center shrink-0"
      style={{ width: size + 4, height: size }}
      aria-hidden="true"
    >
      <CurrencyFlagSvg code={base} size={flagSize} className="z-10" />
      <CurrencyFlagSvg code={quote} size={flagSize} className="-ml-2 z-0" />
    </span>
  );
};

const BROKER_STYLES: Record<BrokerChoice, { code: string; bg: string; fg: string; ring: string }> = {
  Quotex: { code: 'QX', bg: '#064E3B', fg: '#34D399', ring: '#10B981' },
  'Pocket Option': { code: 'PO', bg: '#1E3A8A', fg: '#60A5FA', ring: '#3B82F6' },
  'IQ Option': { code: 'IQ', bg: '#7C2D12', fg: '#FB923C', ring: '#F97316' },
  'Olymp Trade': { code: 'OT', bg: '#0F172A', fg: '#38BDF8', ring: '#0EA5E9' },
  Binomo: { code: 'BN', bg: '#713F12', fg: '#FACC15', ring: '#EAB308' },
  Exnova: { code: 'EX', bg: '#3B0764', fg: '#C084FC', ring: '#A855F7' },
  Deriv: { code: 'DV', bg: '#7F1D1D', fg: '#F87171', ring: '#EF4444' },
  ExpertOption: { code: 'EO', bg: '#0C4A6E', fg: '#38BDF8', ring: '#0284C7' },
  Binarium: { code: 'BR', bg: '#172554', fg: '#93C5FD', ring: '#2563EB' },
  RaceOption: { code: 'RO', bg: '#701A75', fg: '#F0ABFC', ring: '#D946EF' },
  IQCent: { code: 'IC', bg: '#14532D', fg: '#4ADE80', ring: '#22C55E' },
  CloseOption: { code: 'CO', bg: '#312E81', fg: '#A5B4FC', ring: '#6366F1' },
  Nadex: { code: 'NX', bg: '#065F46', fg: '#6EE7B7', ring: '#059669' },
  Finmax: { code: 'FM', bg: '#78350F', fg: '#FCD34D', ring: '#D97706' },
  'Spectre.ai': { code: 'SP', bg: '#2E1065', fg: '#DDD6FE', ring: '#8B5CF6' },
  BinaryCent: { code: 'BC', bg: '#881337', fg: '#FDA4AF', ring: '#F43F5E' },
  VideForex: { code: 'VF', bg: '#134E4A', fg: '#5EEAD4', ring: '#14B8A6' },
  Bubinga: { code: 'BB', bg: '#164E63', fg: '#22D3EE', ring: '#06B6D4' },
  Alpari: { code: 'AL', bg: '#1E293B', fg: '#E2E8F0', ring: '#64748B' },
  Exness: { code: 'EN', bg: '#451A03', fg: '#FBBF24', ring: '#F59E0B' },
  FBS: { code: 'FB', bg: '#052E16', fg: '#4ADE80', ring: '#22C55E' },
  InstaForex: { code: 'IF', bg: '#450A0A', fg: '#F87171', ring: '#EF4444' },
  'FP Markets': { code: 'FP', bg: '#082F49', fg: '#38BDF8', ring: '#0EA5E9' },
  Pepperstone: { code: 'PS', bg: '#042F2E', fg: '#2DD4BF', ring: '#14B8A6' },
  Other: { code: 'FX', bg: '#1E293B', fg: '#94A3B8', ring: '#475569' },
};

export const BrokerIcon: React.FC<{ broker: BrokerChoice; size?: number }> = ({ broker, size = 22 }) => {
  const style = BROKER_STYLES[broker] ?? BROKER_STYLES.Other;
  if (broker === 'Other') {
    return (
      <span
        className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-300 shrink-0"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <Globe className="w-3.5 h-3.5" />
      </span>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="6" fill={style.bg} stroke={style.ring} strokeWidth="1.4" />
      <text
        x="12"
        y="15.2"
        textAnchor="middle"
        fill={style.fg}
        fontSize="9.5"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        {style.code}
      </text>
    </svg>
  );
};

export const RiskIcon: React.FC<{ risk: RiskPreset }> = ({ risk }) => {
  if (risk === 'CONSERVATIVE') return <ShieldCheck className="w-4 h-4 text-[#22C55E] shrink-0" />;
  if (risk === 'MODERATE') return <Gauge className="w-4 h-4 text-sky-400 shrink-0" />;
  return <Flame className="w-4 h-4 text-amber-400 shrink-0" />;
};

export const TimeframeIcon: React.FC<{ tf: Timeframe }> = ({ tf }) => {
  if (tf === '5s' || tf === '30s') return <Zap className="w-4 h-4 text-amber-400 shrink-0" />;
  if (tf === '1m') return <Timer className="w-4 h-4 text-[#22C55E] shrink-0" />;
  return <Clock className="w-4 h-4 text-sky-400 shrink-0" />;
};

export const ThemeIcon: React.FC<{ theme: ThemePreset }> = ({ theme }) =>
  theme === 'obsidian' ? (
    <Moon className="w-4 h-4 text-sky-400 shrink-0" />
  ) : (
    <Monitor className="w-4 h-4 text-[#22C55E] shrink-0" />
  );
