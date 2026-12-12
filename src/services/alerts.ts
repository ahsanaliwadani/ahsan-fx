import { SignalDirection } from '../types/trading';

let audioCtx: AudioContext | null = null;

export function playSignalChime(direction: SignalDirection) {
  if (direction === 'NO TRADE' || typeof window === 'undefined') return;
  try {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    if (!audioCtx) audioCtx = new AudioContextCtor();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const freqs = direction === 'UP' ? [587.33, 880] : [523.25, 349.23];

    freqs.forEach((freq, idx) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.22);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.24);
    });
  } catch {
    // Ignore autoplay blocks gracefully
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  return await Notification.requestPermission();
}

export function sendBrowserSignalNotification(options: {
  symbol: string;
  direction: SignalDirection;
  strength: number;
  expiry: string;
  entryPrice: string;
}) {
  if (options.direction === 'NO TRADE') return;
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    new Notification(`Ahsan FX · ${options.symbol} — ${options.direction} (Strength ${options.strength}/100)`, {
      body: `Entry ${options.entryPrice} | Expiry: ${options.expiry}`,
      tag: `signal-${options.symbol}`,
    });
  } catch {
    // Ignore notification delivery errors in sandboxed iframes
  }
}
