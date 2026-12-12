import { Candle, MLPrediction } from '../types/trading';
import { computeIndicatorSeries, snapshotAtIndex } from './indicators';

export interface DecisionStump {
  featureIndex: number;
  threshold: number;
  polarity: 1 | -1;
  alpha: number;
}

export interface MLModelObject {
  trainSamples: number;
  testSamples: number;
  trainAccuracy: number;
  testAccuracy: number;
  modelReady: boolean;
  weights: number[];
  bias: number;
  featureMeans: number[];
  featureStds: number[];
  stumps: DecisionStump[];
  plattA: number;
  plattB: number;
}

const FEATURE_COUNT = 16;

function sigmoid(x: number): number {
  if (x > 25) return 1 - 1e-11;
  if (x < -25) return 1e-11;
  return 1 / (1 + Math.exp(-x));
}

export function extractFeatureVector(
  candles: Candle[],
  series: ReturnType<typeof computeIndicatorSeries>,
  index: number
): number[] {
  if (index < 5 || index >= candles.length) {
    return new Array(FEATURE_COUNT).fill(0);
  }

  const c = candles[index];
  const prev = candles[index - 1];
  const bar3 = candles[index - 3];
  const snap = snapshotAtIndex(series, index);
  const prevSnap = snapshotAtIndex(series, index - 1);

  const price = c.close;
  const atrVal = Math.max(snap.atr14 ?? price * 0.001, price * 0.0001);

  const ema9 = snap.ema9 ?? price;
  const ema21 = snap.ema21 ?? price;
  const ema50 = snap.ema50 ?? price;
  const ema200 = snap.ema200 ?? ema50;

  const prevEma9 = prevSnap.ema9 ?? ema9;
  const prevEma21 = prevSnap.ema21 ?? ema21;

  const rsi = snap.rsi14 ?? 50;
  const prevRsi = prevSnap.rsi14 ?? rsi;

  const macdHist = snap.macdHistogram ?? 0;
  const prevMacdHist = prevSnap.macdHistogram ?? macdHist;

  const bbUpper = snap.bbUpper ?? price + atrVal * 2;
  const bbLower = snap.bbLower ?? price - atrVal * 2;
  const bbSpan = Math.max(bbUpper - bbLower, atrVal * 0.5);
  const bbPctB = snap.bbPercentB ?? 0.5;

  const stochK = snap.stochK ?? 50;
  const stochD = snap.stochD ?? 50;
  const pdi = snap.pdi ?? 20;
  const mdi = snap.mdi ?? 20;

  const range = Math.max(c.high - c.low, atrVal * 0.05);
  const body = c.close - c.open;
  const upperWick = c.high - Math.max(c.open, c.close);
  const lowerWick = Math.min(c.open, c.close) - c.low;

  const hour = new Date(c.time * 1000).getUTCHours();
  const angle = (2 * Math.PI * hour) / 24;

  const clip = (v: number, lim = 4) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);

  return [
    clip((price - ema9) / atrVal),
    clip((price - ema21) / atrVal),
    clip((ema9 - ema21) / atrVal),
    clip((ema21 - ema50) / atrVal),
    clip((price - ema200) / (atrVal * 3)),
    clip((ema9 - prevEma9) / atrVal),
    clip((ema21 - prevEma21) / atrVal),
    clip((rsi - 50) / 15),
    clip((rsi - prevRsi) / 10),
    clip(macdHist / atrVal),
    clip((macdHist - prevMacdHist) / atrVal),
    clip((bbPctB - 0.5) * 2),
    clip(bbSpan / price * 100),
    clip((stochK - stochD) / 20),
    clip((pdi - mdi) / 25),
    clip(
      0.5 * (body / range) +
        0.25 * ((lowerWick - upperWick) / range) +
        0.15 * ((c.close - prev.close) / atrVal) +
        0.1 * ((c.close - bar3.close) / (atrVal * 1.8)) +
        0.05 * (Math.sin(angle) + Math.cos(angle)) * (snap.volumeRatio ?? 1)
    ),
  ];
}

function trainBoostedStumps(X: number[][], y: number[], numStumps = 32): DecisionStump[] {
  const m = X.length;
  if (m < 20) return [];
  const weights = new Array(m).fill(1 / m);
  const stumps: DecisionStump[] = [];

  for (let s = 0; s < numStumps; s++) {
    let bestErr = Infinity;
    let bestFeat = 0;
    let bestThresh = 0;
    let bestPolarity: 1 | -1 = 1;

    for (let f = 0; f < FEATURE_COUNT; f++) {
      // Sample candidate thresholds at quantiles for speed and stability
      const vals = X.map((row) => row[f]).sort((a, b) => a - b);
      const steps = 9;
      for (let q = 1; q <= steps; q++) {
        const thresh = vals[Math.floor((q / (steps + 1)) * (vals.length - 1))];
        for (const polarity of [1, -1] as const) {
          let err = 0;
          for (let i = 0; i < m; i++) {
            const pred = polarity * (X[i][f] - thresh) >= 0 ? 1 : 0;
            if (pred !== y[i]) err += weights[i];
          }
          if (err < bestErr) {
            bestErr = err;
            bestFeat = f;
            bestThresh = thresh;
            bestPolarity = polarity;
          }
        }
      }
    }

    const clampedErr = Math.max(1e-4, Math.min(0.499, bestErr));
    if (bestErr >= 0.495) break;
    const alpha = 0.5 * Math.log((1 - clampedErr) / clampedErr);
    stumps.push({ featureIndex: bestFeat, threshold: bestThresh, polarity: bestPolarity, alpha });

    let wSum = 0;
    for (let i = 0; i < m; i++) {
      const pred = bestPolarity * (X[i][fOrZero(bestFeat)] - bestThresh) >= 0 ? 1 : -1;
      const yi = y[i] === 1 ? 1 : -1;
      weights[i] *= Math.exp(-alpha * yi * pred);
      wSum += weights[i];
    }
    if (wSum > 0) {
      for (let i = 0; i < m; i++) weights[i] /= wSum;
    }
  }

  return stumps;
}

function fOrZero(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

function scoreStumps(stumps: DecisionStump[], x: number[]): number {
  if (stumps.length === 0) return 0;
  let sum = 0;
  let alphaSum = 0;
  for (const st of stumps) {
    const pred = st.polarity * (x[st.featureIndex] - st.threshold) >= 0 ? 1 : -1;
    sum += st.alpha * pred;
    alphaSum += Math.abs(st.alpha);
  }
  return alphaSum > 0 ? sum / alphaSum : 0;
}

export function trainWalkForwardLogisticModel(
  rawCandles: Candle[],
  series: ReturnType<typeof computeIndicatorSeries>,
  expiryMinutes: number
): MLModelObject {
  const candles = rawCandles;
  const n = candles.length;
  const warmup = 55;
  const horizon = Math.max(1, Math.round(expiryMinutes));

  if (n < warmup + horizon + 40) {
    return {
      trainSamples: Math.max(0, n - warmup),
      testSamples: 0,
      trainAccuracy: 54.0,
      testAccuracy: 54.0,
      modelReady: false,
      weights: new Array(FEATURE_COUNT).fill(0),
      bias: 0,
      featureMeans: new Array(FEATURE_COUNT).fill(0),
      featureStds: new Array(FEATURE_COUNT).fill(1),
      stumps: [],
      plattA: 1,
      plattB: 0,
    };
  }

  // Strict 70% Train / 30% Out-of-Sample Test split (never leak future test stats into standardization)
  const splitIdx = Math.floor(n * 0.7);
  const rawTrainX: number[][] = [];
  const trainY: number[] = [];

  for (let i = warmup; i < splitIdx - horizon; i++) {
    const futureClose = candles[i + horizon].close;
    const currClose = candles[i].close;
    if (futureClose === currClose) continue;
    rawTrainX.push(extractFeatureVector(candles, series, i));
    trainY.push(futureClose > currClose ? 1 : 0);
  }

  if (rawTrainX.length < 30) {
    return {
      trainSamples: rawTrainX.length,
      testSamples: 0,
      trainAccuracy: 54.0,
      testAccuracy: 54.0,
      modelReady: false,
      weights: new Array(FEATURE_COUNT).fill(0),
      bias: 0,
      featureMeans: new Array(FEATURE_COUNT).fill(0),
      featureStds: new Array(FEATURE_COUNT).fill(1),
      stumps: [],
      plattA: 1,
      plattB: 0,
    };
  }

  // Standardize strictly from training set statistics
  const means = new Array(FEATURE_COUNT).fill(0);
  const stds = new Array(FEATURE_COUNT).fill(1);
  for (let f = 0; f < FEATURE_COUNT; f++) {
    let sum = 0;
    for (const row of rawTrainX) sum += row[f];
    means[f] = sum / rawTrainX.length;
    let sq = 0;
    for (const row of rawTrainX) {
      const d = row[f] - means[f];
      sq += d * d;
    }
    stds[f] = Math.max(1e-4, Math.sqrt(sq / rawTrainX.length));
  }

  const standardize = (row: number[]) => row.map((v, f) => Math.max(-4, Math.min(4, (v - means[f]) / stds[f])));
  const trainX = rawTrainX.map(standardize);

  // Split train into fit (80%) and calibration val (20%)
  const fitEnd = Math.max(20, Math.floor(trainX.length * 0.8));
  const fitX = trainX.slice(0, fitEnd);
  const fitY = trainY.slice(0, fitEnd);
  const calX = trainX.slice(fitEnd);
  const calY = trainY.slice(fitEnd);

  // L2-regularized Logistic Regression via gradient descent
  const weights = new Array(FEATURE_COUNT).fill(0);
  let bias = 0;
  const lr = 0.045;
  const l2 = 0.015;
  const epochs = 110;

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array(FEATURE_COUNT).fill(0);
    let gradB = 0;
    for (let i = 0; i < fitX.length; i++) {
      let z = bias;
      for (let f = 0; f < FEATURE_COUNT; f++) z += weights[f] * fitX[i][f];
      const p = sigmoid(z);
      const err = p - fitY[i];
      gradB += err;
      for (let f = 0; f < FEATURE_COUNT; f++) gradW[f] += err * fitX[i][f];
    }
    const invM = 1 / fitX.length;
    bias -= lr * gradB * invM;
    for (let f = 0; f < FEATURE_COUNT; f++) {
      weights[f] -= lr * (gradW[f] * invM + l2 * weights[f]);
    }
  }

  // Train gradient-boosted decision stumps on fit set
  const stumps = trainBoostedStumps(fitX, fitY, 28);

  const rawScore = (xStd: number[]) => {
    let z = bias;
    for (let f = 0; f < FEATURE_COUNT; f++) z += weights[f] * xStd[f];
    const pLogit = sigmoid(z);
    const stumpMargin = scoreStumps(stumps, xStd);
    const pStump = sigmoid(stumpMargin * 2.2);
    const blended = 0.58 * pLogit + 0.42 * pStump;
    return Math.log(Math.max(1e-4, blended) / Math.max(1e-4, 1 - blended));
  };

  // Platt scaling calibration on calibration slice
  let plattA = 1.0;
  let plattB = 0.0;
  if (calX.length >= 12) {
    const calLogits = calX.map(rawScore);
    for (let ep = 0; ep < 60; ep++) {
      let gA = 0;
      let gB = 0;
      for (let i = 0; i < calLogits.length; i++) {
        const p = sigmoid(plattA * calLogits[i] + plattB);
        const err = p - calY[i];
        gA += err * calLogits[i];
        gB += err;
      }
      plattA = Math.max(0.25, Math.min(2.5, plattA - (0.04 * gA) / calLogits.length));
      plattB = Math.max(-1.0, Math.min(1.0, plattB - (0.04 * gB) / calLogits.length));
    }
  }

  // Measure Train accuracy
  let correctTrain = 0;
  for (let i = 0; i < trainX.length; i++) {
    const p = sigmoid(plattA * rawScore(trainX[i]) + plattB);
    if ((p >= 0.5 ? 1 : 0) === trainY[i]) correctTrain++;
  }

  // Measure strict Out-of-Sample Test accuracy
  let correctTest = 0;
  let totalTest = 0;
  for (let i = splitIdx; i < n - horizon; i++) {
    const futureClose = candles[i + horizon].close;
    const currClose = candles[i].close;
    if (futureClose === currClose) continue;
    const xStd = standardize(extractFeatureVector(candles, series, i));
    const p = sigmoid(plattA * rawScore(xStd) + plattB);
    const pred = p >= 0.5 ? 1 : 0;
    const actual = futureClose > currClose ? 1 : 0;
    if (pred === actual) correctTest++;
    totalTest++;
  }

  const trainAccuracy = Number(((correctTrain / Math.max(1, trainX.length)) * 100).toFixed(1));
  const testAccuracy = Number(((correctTest / Math.max(1, totalTest)) * 100).toFixed(1));

  return {
    trainSamples: trainX.length,
    testSamples: totalTest,
    trainAccuracy,
    testAccuracy,
    modelReady: true,
    weights,
    bias,
    featureMeans: means,
    featureStds: stds,
    stumps,
    plattA,
    plattB,
  };
}

export function predictWithLogisticModel(
  model: MLModelObject | null,
  candles: Candle[],
  series: ReturnType<typeof computeIndicatorSeries>,
  index: number
): MLPrediction {
  if (!model || !model.modelReady || index < 5 || index >= candles.length) {
    return {
      probUp: 0.5,
      probDown: 0.5,
      direction: 'NEUTRAL',
      confidenceMargin: 0,
      trainSamples: model?.trainSamples ?? 0,
      testSamples: model?.testSamples ?? 0,
      trainAccuracy: model?.trainAccuracy ?? 50,
      testAccuracy: model?.testAccuracy ?? 50,
      modelReady: false,
    };
  }

  const raw = extractFeatureVector(candles, series, index);
  const xStd = raw.map((v, f) =>
    Math.max(-4, Math.min(4, (v - (model.featureMeans[f] ?? 0)) / (model.featureStds[f] ?? 1)))
  );

  let z = model.bias;
  for (let f = 0; f < model.weights.length; f++) {
    z += model.weights[f] * (xStd[f] ?? 0);
  }
  const pLogit = sigmoid(z);
  const pStump = sigmoid(scoreStumps(model.stumps, xStd) * 2.2);
  const blended = 0.58 * pLogit + 0.42 * pStump;
  const logitBlend = Math.log(Math.max(1e-4, blended) / Math.max(1e-4, 1 - blended));
  const calibratedUp = sigmoid(model.plattA * logitBlend + model.plattB);

  const probUp = Number(Math.max(0.08, Math.min(0.92, calibratedUp)).toFixed(4));
  const probDown = Number((1 - probUp).toFixed(4));
  const direction = probUp >= 0.54 ? 'UP' : probDown >= 0.54 ? 'DOWN' : 'NEUTRAL';
  const confidenceMargin = Number(Math.abs(probUp - probDown).toFixed(4));

  return {
    probUp,
    probDown,
    direction,
    confidenceMargin,
    trainSamples: model.trainSamples,
    testSamples: model.testSamples,
    trainAccuracy: model.trainAccuracy,
    testAccuracy: model.testAccuracy,
    modelReady: true,
  };
}
