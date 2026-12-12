# SignalDesk AI

SignalDesk AI is a browser-based binary options signal analyzer built for Quotex and Pocket Option workflows. It works out of the box with **zero API keys**, **zero accounts**, **zero external AI APIs**, and **zero simulated/demo candle feeds**.

> **Honesty & Risk Disclosure:** SignalDesk AI never claims guaranteed profits or 100% accuracy. The **Strength (0–100)** score measures technical indicator agreement, walk-forward ML probability alignment, regime fit, and historical out-of-sample edge — it is **not** a win probability. Break-even win rate at an 85% payout is **54.1%**.

---

## Architecture & Features

- **Public Exchange Feeds (No Keys Required)**
  - Historical candles (`1000` bars on `1m`, plus `5m` and `15m` context) via `api.binance.com` with automatic fallback to `data-api.binance.vision`, **OKX** public candles, and **Bybit** public klines.
  - Real-time `1m` streaming via `wss://stream.binance.com:9443/ws/<symbol>@kline_1m` with automatic reconnect and REST polling fallback.
  - Searchable USDT pair selector supporting `BTCUSDT`, `ETHUSDT`, `BNBUSDT`, `SOLUSDT`, `XRPUSDT`, `DOGEUSDT`, `ADAUSDT`, `LTCUSDT`, `EURUSDT`, `GBPUSDT`, `PAXGUSDT`, plus dynamic search for any `*USDT` pair on Binance/OKX.

- **Quantitative Signal Engine (Web Worker)**
  - Local indicator math (`technicalindicators` + custom VWAP, volume ratio/spike, ATR Z-score, S/R clustering, HH/HL & LH/LL structure, breakout/false-breakout detection).
  - Zone-gated candlestick patterns (Engulfing, Hammer, Shooting Star, Pin Bar, Doji, Morning/Evening Star, Inside Bar) counted only at S/R zones or Bollinger edges.
  - Regime classification (`TRENDING` ADX > 25, `RANGING` ADX < 20, `VOLATILE` / `DEAD` forced to `NO TRADE`).
  - Multi-timeframe confluence (`1m + 5m + 15m`) — never trades against the `15m` trend.
  - **Built-in Walk-Forward Logistic Regression**: Gradient-descent binary classifier trained strictly on the first 70% of candles and validated out-of-sample on the remaining 30%, retrained automatically every hour.
  - **Anti-Repaint Locking**: Signals lock only in the last 10–15 seconds before `1m` candle close and remain immutable once issued for that candle.
  - Local template explanations generated deterministically from triggered conditions.

- **Self-Validation & Live Accuracy Tracker**
  - Walk-forward grid search Auto-Optimizer on TRAIN set (70%), verified on TEST set (30%) with overfitting rejection.
  - Pair status labeled **Tradable** only when out-of-sample win rate **> 56%** across **>= 30** test trades; otherwise **Not recommended**.
  - Live signal tracker auto-resolves issued signals against real candle closes and tracks win rate per pair, per hour of day (UTC), and per regime. Any pair dropping below **52%** over its last 30 live signals is automatically paused.

- **Risk Management & Trade Journal**
  - Fixed 1–2% stake calculator (strictly **no martingale** option anywhere).
  - Daily loss limit and max trades/day guard (`"Stop trading for today"` lock).
  - Persistent `localStorage` journal with equity curve and best/worst pair analytics.

---

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. No `.env` keys are required.

### Build & Tests

```bash
npm test
npm run lint
npm run build
```

---

Educational analysis tool. Binary options involve very high risk. Never trade money you cannot afford to lose.
