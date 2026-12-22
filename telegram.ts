interface Haptics {
  impactOccurred(style: string): void;
  notificationOccurred(type: string): void;
}

interface TelegramWebApp {
  ready(): void;
  expand(): void;
  setHeaderColor?(color: string): void;
  HapticFeedback?: Haptics;
  openTelegramLink?(link: string): void;
}

export const tg: TelegramWebApp | undefined = (
  window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }
).Telegram?.WebApp;

export function initTelegram(): void {
  try {
    tg?.ready();
    tg?.expand();
    tg?.setHeaderColor?.('#050a18');
  } catch {
    /* outside Telegram */
  }
}

export function haptic(kind: 'light' | 'medium' | 'success' | 'error'): void {
  try {
    if (!tg?.HapticFeedback) return;
    if (kind === 'success' || kind === 'error') tg.HapticFeedback.notificationOccurred(kind);
    else tg.HapticFeedback.impactOccurred(kind);
  } catch {
    /* noop */
  }
}
