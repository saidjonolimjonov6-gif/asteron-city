import { X, Gem, Coins } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatFull } from '@/lib/types';
import { haptic } from '@/lib/telegram';

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="animate-slide-up relative w-full max-w-md rounded-t-3xl border-t border-gold-500/25 bg-navy-800/95 px-5 pt-4 pb-8 max-h-[75vh] overflow-y-auto no-scrollbar backdrop-blur">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-gold-500/30" />
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-gold-200">{title}</h3>
          <button
            onClick={() => {
              haptic('light');
              onClose();
            }}
            className="ghost-btn rounded-full p-1.5"
            aria-label="Yopish"
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Btn({
  children,
  onClick,
  disabled,
  variant = 'gold',
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'gold' | 'ghost';
  className?: string;
}) {
  return (
    <button
      onClick={() => {
        haptic('light');
        onClick?.();
      }}
      disabled={disabled}
      className={`${variant === 'gold' ? 'gold-btn' : 'ghost-btn'} rounded-xl px-4 py-2.5 text-sm font-bold ${className}`}
    >
      {children}
    </button>
  );
}

export function Money({ value, short }: { value: number; short?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Gem size={13} className="text-gold-400" />
      {short ? formatFull(value) : formatFull(value)}
    </span>
  );
}

export function CoinPill({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Coins size={12} className="text-gold-400" />
      {formatFull(value)}
    </span>
  );
}

export function LevelDots({ level }: { level: number }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`h-1.5 w-1.5 rounded-full ${i <= level ? 'bg-gold-400' : 'bg-navy-500'}`}
        />
      ))}
    </span>
  );
}
