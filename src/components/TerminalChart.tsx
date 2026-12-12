import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  IChartApi,
  ISeriesApi,
  LineSeries,
  UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import { bollingerbands, ema } from 'technicalindicators';
import { AlertTriangle, Clock, RefreshCw, RotateCcw } from 'lucide-react';
import { getPairById } from '../engine/constants';
import { useAnalyzerStore } from '../store/useAnalyzerStore';
import { Candle, ChartOverlays, Timeframe } from '../types/trading';
import { BrokerIcon, PairIcon, TimeframeIcon } from './AssetIcons';

const TIMEFRAMES: Timeframe[] = ['5s', '30s', '1m', '5m', '15m'];

function alignIndicatorLine(
  candles: Candle[],
  values: Array<number | null>
): Array<{ time: UTCTimestamp; value: number }> {
  const offset = candles.length - values.length;
  if (offset < 0) return [];
  const out: Array<{ time: UTCTimestamp; value: number }> = [];
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    const c = candles[i + offset];
    if (!c || val === null || !Number.isFinite(val)) continue;
    out.push({ time: c.time as UTCTimestamp, value: val });
  }
  return out;
}

export const TerminalChart: React.FC<{ secondsToClose: number }> = ({ secondsToClose }) => {
  const selectedPairId = useAnalyzerStore((s) => s.selectedPairId);
  const timeframe = useAnalyzerStore((s) => s.timeframe);
  const setTimeframe = useAnalyzerStore((s) => s.setTimeframe);
  const overlays = useAnalyzerStore((s) => s.overlays);
  const toggleOverlay = useAnalyzerStore((s) => s.toggleOverlay);
  const candlesByPair = useAnalyzerStore((s) => s.candlesByPair);
  const signalsByPair = useAnalyzerStore((s) => s.signalsByPair);
  const loadingPair = useAnalyzerStore((s) => s.loadingPair);
  const feedErrorByPair = useAnalyzerStore((s) => s.feedErrorByPair);
  const settings = useAnalyzerStore((s) => s.settings);
  const loadPairData = useAnalyzerStore((s) => s.loadPairData);

  const pair = getPairById(selectedPairId);
  const candles = candlesByPair[selectedPairId]?.[timeframe] ?? candlesByPair[selectedPairId]?.['1m'] ?? [];
  const signal = signalsByPair[selectedPairId];
  const loading = Boolean(loadingPair[selectedPairId]) && candles.length === 0;
  const feedError = feedErrorByPair[selectedPairId];
  const params = settings.indicatorParams;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const srPriceLinesRef = useRef<Array<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']>>>([]);
  const [hovered, setHovered] = useState<{ open: number; high: number; low: number; close: number; time: number } | null>(
    null
  );

  const chartCandles = useMemo(() => {
    const dedup = new Map<number, { time: UTCTimestamp; open: number; high: number; low: number; close: number }>();
    for (const c of candles) {
      dedup.set(c.time, {
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      });
    }
    return Array.from(dedup.values()).sort((a, b) => Number(a.time) - Number(b.time));
  }, [candles]);

  const chartBg = settings.theme === 'obsidian' ? '#050811' : '#0B1221';
  const candleKey = `${selectedPairId}:${timeframe}:${candles.length > 0 ? candles[0].time : 0}:${
    candles.length
  }:${JSON.stringify(overlays)}:${chartBg}`;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: chartBg },
        textColor: '#94A3B8',
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(148, 163, 184, 0.06)' },
        horzLines: { color: 'rgba(148, 163, 184, 0.06)' },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor: 'rgba(148, 163, 184, 0.16)',
        timeVisible: true,
        secondsVisible: timeframe === '5s' || timeframe === '30s',
      },
      width: el.clientWidth,
      height: el.clientHeight || 470,
    });
    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#22C55E',
      downColor: '#EF4444',
      borderVisible: false,
      wickUpColor: '#22C55E',
      wickDownColor: '#EF4444',
      priceFormat: {
        type: 'price',
        precision: pair.digits,
        minMove: Number((10 ** -pair.digits).toFixed(pair.digits)),
      },
    });
    candleSeriesRef.current = candleSeries;

    if (chartCandles.length > 0) {
      candleSeries.setData(chartCandles);

      const closes = candles.map((c) => c.close);
      if (overlays.ema9 && closes.length >= params.emaFast) {
        const s = chart.addSeries(LineSeries, { color: '#38BDF8', lineWidth: 1, priceLineVisible: false });
        s.setData(alignIndicatorLine(candles, ema({ period: params.emaFast, values: closes })));
      }
      if (overlays.ema21 && closes.length >= params.emaMid) {
        const s = chart.addSeries(LineSeries, { color: '#F59E0B', lineWidth: 1, priceLineVisible: false });
        s.setData(alignIndicatorLine(candles, ema({ period: params.emaMid, values: closes })));
      }
      if (overlays.ema50 && closes.length >= params.emaSlow) {
        const s = chart.addSeries(LineSeries, { color: '#A855F7', lineWidth: 1, priceLineVisible: false });
        s.setData(alignIndicatorLine(candles, ema({ period: params.emaSlow, values: closes })));
      }
      if (overlays.ema200 && closes.length >= params.emaMacro) {
        const s = chart.addSeries(LineSeries, { color: '#E2E8F0', lineWidth: 2, priceLineVisible: false });
        s.setData(alignIndicatorLine(candles, ema({ period: params.emaMacro, values: closes })));
      }
      if (overlays.bb && closes.length >= params.bbPeriod) {
        const bbVals = bollingerbands({ period: params.bbPeriod, stdDev: params.bbStdDev, values: closes });
        const upper = chart.addSeries(LineSeries, { color: 'rgba(56, 189, 248, 0.42)', lineWidth: 1, priceLineVisible: false });
        const lower = chart.addSeries(LineSeries, { color: 'rgba(56, 189, 248, 0.42)', lineWidth: 1, priceLineVisible: false });
        upper.setData(alignIndicatorLine(candles, bbVals.map((b) => b.upper)));
        lower.setData(alignIndicatorLine(candles, bbVals.map((b) => b.lower)));
      }

      const total = chartCandles.length;
      if (total > 110) {
        chart.timeScale().setVisibleLogicalRange({ from: total - 110, to: total + 3 });
      } else {
        chart.timeScale().fitContent();
      }
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHovered(null);
        return;
      }
      const datum = param.seriesData.get(candleSeries) as
        | { open: number; high: number; low: number; close: number }
        | undefined;
      if (datum && typeof datum.open === 'number') {
        setHovered({
          open: datum.open,
          high: datum.high,
          low: datum.low,
          close: datum.close,
          time: Number(param.time),
        });
      }
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({
          width: Math.floor(entry.contentRect.width),
          height: Math.floor(entry.contentRect.height) || 470,
        });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      srPriceLinesRef.current = [];
      candleSeriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candleKey]);

  const lastCandle = candles[candles.length - 1];
  useEffect(() => {
    if (!candleSeriesRef.current || !lastCandle) return;
    try {
      candleSeriesRef.current.update({
        time: lastCandle.time as UTCTimestamp,
        open: lastCandle.open,
        high: lastCandle.high,
        low: lastCandle.low,
        close: lastCandle.close,
      });
    } catch {
      // ignore out-of-order live tick update
    }
  }, [lastCandle]);

  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;

    for (const line of srPriceLinesRef.current) {
      series.removePriceLine(line);
    }
    srPriceLinesRef.current = [];

    if (overlays.sr && signal) {
      for (const sup of signal.supportLevels) {
        srPriceLinesRef.current.push(
          series.createPriceLine({
            price: sup,
            color: 'rgba(34, 197, 94, 0.55)',
            lineWidth: 1,
            lineStyle: 3,
            axisLabelVisible: true,
            title: 'SUP',
          })
        );
      }
      for (const res of signal.resistanceLevels) {
        srPriceLinesRef.current.push(
          series.createPriceLine({
            price: res,
            color: 'rgba(239, 68, 68, 0.55)',
            lineWidth: 1,
            lineStyle: 3,
            axisLabelVisible: true,
            title: 'RES',
          })
        );
      }
    }

    if (signal && (signal.direction === 'UP' || signal.direction === 'DOWN')) {
      srPriceLinesRef.current.push(
        series.createPriceLine({
          price: signal.entryPrice,
          color: signal.direction === 'UP' ? '#22C55E' : '#EF4444',
          lineWidth: 2,
          lineStyle: 2,
          axisLabelVisible: true,
          title: `${signal.direction} (${signal.strength})`,
        })
      );
    }
  }, [overlays.sr, signal]);

  const bar = hovered ?? lastCandle;
  const barTimeStr = bar
    ? new Date(bar.time * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
    : '--';

  const overlayButtons: Array<{ key: keyof ChartOverlays; label: string; dotColor: string }> = [
    { key: 'ema9', label: 'EMA 9', dotColor: 'bg-sky-400' },
    { key: 'ema21', label: 'EMA 21', dotColor: 'bg-amber-400' },
    { key: 'ema50', label: 'EMA 50', dotColor: 'bg-purple-400' },
    { key: 'ema200', label: 'EMA 200', dotColor: 'bg-slate-200' },
    { key: 'bb', label: 'BB(20,2)', dotColor: 'bg-cyan-400' },
    { key: 'sr', label: 'S/R', dotColor: 'bg-emerald-400' },
  ];

  return (
    <section className="flex-1 min-w-0 bg-[#0B1221] border border-slate-800/90 rounded-2xl overflow-hidden flex flex-col">
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <PairIcon pairId={selectedPairId} size={26} />
            <h1 className="font-display font-bold text-base text-[#F8FAFC] whitespace-nowrap">
              {pair.symbol}
              {settings.marketMode === 'OTC' ? ' (OTC)' : ''}
            </h1>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-mono-num text-slate-400 whitespace-nowrap">
            <BrokerIcon broker={settings.broker} size={16} />
            <span>
              {settings.broker} · {candles.length} bars
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-xs font-mono-num text-slate-300 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 text-[#22C55E]" />
            <span>Bar Close: {secondsToClose}s</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1 bg-[#060B16] p-1 rounded-xl border border-slate-800 overflow-x-auto">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`min-h-[36px] sm:min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-mono-num flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  timeframe === tf
                    ? 'bg-[#22C55E] text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {timeframe === tf && <TimeframeIcon tf={tf} />}
                <span>{tf}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {overlayButtons.map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() => toggleOverlay(btn.key)}
                className={`min-h-[36px] sm:min-h-[30px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                  overlays[btn.key]
                    ? 'border-slate-600 bg-slate-800 text-slate-100'
                    : 'border-slate-800 bg-[#060B16] text-slate-500 hover:text-slate-300'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${btn.dotColor}`} />
                <span>{btn.label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => chartRef.current?.timeScale().fitContent()}
              title="Fit chart content"
              aria-label="Fit chart content"
              className="min-h-[36px] min-w-[36px] sm:min-h-[30px] sm:min-w-[30px] flex items-center justify-center rounded-lg border border-slate-800 bg-[#060B16] text-slate-400 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {bar && (
        <div className="px-4 py-1.5 border-b border-slate-800/70 flex flex-wrap items-center gap-4 text-[11px] font-mono-num text-slate-400">
          <span>{barTimeStr}</span>
          <span>O {bar.open.toFixed(pair.digits)}</span>
          <span>H {bar.high.toFixed(pair.digits)}</span>
          <span>L {bar.low.toFixed(pair.digits)}</span>
          <span className={bar.close >= bar.open ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
            C {bar.close.toFixed(pair.digits)}
          </span>
        </div>
      )}

      {feedError && (
        <div className="px-4 py-2.5 bg-red-500/10 border-b border-red-500/30 flex items-center justify-between gap-3 text-xs text-red-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>Network Error — {feedError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPairData(selectedPairId)}
            className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-100 flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      <div className="relative flex-1 min-h-[340px] sm:min-h-[460px] lg:min-h-[540px]">
        {loading && (
          <div className="absolute inset-0 z-10 p-4 space-y-3 bg-[#0B1221]">
            <div className="h-6 w-52 rounded bg-slate-800/70 animate-pulse" />
            <div className="h-[290px] sm:h-[395px] w-full rounded-lg bg-slate-900/70 animate-pulse" />
          </div>
        )}
        {!loading && candles.length === 0 && feedError && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center bg-[#0B1221]">
            <AlertTriangle className="w-8 h-8 text-red-400 mb-2" />
            <p className="text-sm font-medium text-slate-200">Network Error — Live Market Feed Unavailable</p>
            <p className="text-xs text-slate-400 mt-1 max-w-md">{feedError}</p>
            <button
              type="button"
              onClick={() => void loadPairData(selectedPairId)}
              className="mt-4 min-h-[44px] px-5 py-2 rounded-xl bg-[#22C55E] text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        )}
        <div ref={containerRef} className="w-full h-full min-h-[340px] sm:min-h-[460px] lg:min-h-[540px]" />
      </div>
    </section>
  );
};
