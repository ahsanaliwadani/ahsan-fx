# Ahsan FX

Ahsan FX is a live-data Forex and Crypto binary options trading terminal built for Quotex, Pocket Option, and related platforms. It connects directly to real exchange and market feeds with **zero demo/simulated candles** and shows an explicit **Network Error** whenever live feeds are unreachable.

> **Transparency & Risk Disclosure:** Ahsan FX never promises guaranteed profits or 100% accuracy. The **Strength (0–100)** score measures weighted technical indicator confluence (Trend, Momentum, Price Action, Volatility, and Support/Resistance) — not win probability. At an 85% broker payout, break-even win rate is **54.1%**.

---

## Features

- **Real-Time Live Feeds (No Demo Fallback)**
  - **Crypto**: Real-time `@trade` WebSocket stream (`wss://stream.binance.com:9443`) + multi-exchange REST fallback (`api.binance.com`, `data-api.binance.vision`, **OKX**, **Bybit**).
  - **Forex**: Live market data via server proxy (`/api/forex/candles`, `/api/forex/ticker`) with optional `TWELVE_DATA_API_KEY` environment override.
  - Clear **Network Error** banner and **Retry** button if connectivity drops.

- **Multi-Timeframe & Turbo 5s–5m Engine**
  - Weighted 5-category technical scoring (30% Trend, 25% Momentum, 20% Price Action, 15% Volatility, 10% Support/Resistance).
  - Sub-second tick momentum and exhaustion/S&R veto filters for `5s`, `30s`, `1m`, `2m`, `3m`, and `5m` expiries.
  - Automatic live-tick settlement and strict fixed-fractional daily risk limits (no martingale).

---

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Build & Tests

```bash
npm test
npm run lint
npm run build
```

---

## Oracle Cloud / Ubuntu Single-Command Deploy

```bash
chmod +x deploy-oracle.sh && sudo ./deploy-oracle.sh <YOUR_GITHUB_REPO_URL>
```

The script automatically detects your Oracle server's public IP, builds Ahsan FX, starts it under **PM2**, configures **Nginx** on port `80` -> `3000`, and opens firewall rules.
