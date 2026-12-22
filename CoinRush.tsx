import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Coins, Clock } from 'lucide-react';
import { Btn } from './ui';
import { haptic } from '@/lib/telegram';

interface Props {
  onFinish: (score: number) => Promise<boolean>;
}

interface Coin {
  id: number;
  x: number;
  y: number;
  born: number;
}

const GAME_MS = 15000;

export function CoinRush({ onFinish }: Props) {
  const [phase, setPhase] = useState<'intro' | 'playing' | 'done'>('intro');
  const [coins, setCoins] = useState<Coin[]>([]);
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(GAME_MS);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<boolean | null>(null);
  const nextId = useRef(0);
  const startRef = useRef(0);
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (phase !== 'playing') return;
    const spawn = setInterval(() => {
      setCoins((prev) => {
        if (prev.length > 7) return prev;
        const area = areaRef.current;
        const w = (area?.clientWidth ?? 300) - 52;
        const h = (area?.clientHeight ?? 300) - 52;
        return [
          ...prev,
          {
            id: nextId.current++,
            x: 6 + Math.random() * w,
            y: 6 + Math.random() * h,
            born: Date.now(),
          },
        ];
      });
    }, 650);
    const tick = setInterval(() => {
      const left = GAME_MS - (Date.now() - startRef.current);
      if (left <= 0) {
        setPhase('done');
        setCoins([]);
        setTimeLeft(0);
      } else {
        setTimeLeft(left);
      }
    }, 100);
    return () => {
      clearInterval(spawn);
      clearInterval(tick);
    };
  }, [phase]);

  function start() {
    setScore(0);
    setCoins([]);
    setTimeLeft(GAME_MS);
    setSaved(null);
    startRef.current = Date.now();
    setPhase('playing');
    haptic('medium');
  }

  async function finish() {
    setSaving(true);
    const ok = await onFinish(score);
    setSaved(ok);
    setSaving(false);
  }

  function pop(coin: Coin) {
    haptic('light');
    setCoins((prev) => prev.filter((c) => c.id !== coin.id));
    setScore((s) => s + 1);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm">
        <span className="flex items-center gap-1.5 font-bold text-gold-300">
          <Coins size={15} /> {score} tanga
        </span>
        <span className="flex items-center gap-1.5 text-slate-300">
          <Clock size={13} /> {(timeLeft / 1000).toFixed(1)}s
        </span>
      </div>

      {phase === 'intro' && (
        <div className="rounded-2xl border border-gold-500/20 bg-navy-900/60 p-4 text-center">
          <p className="text-sm leading-relaxed text-slate-300">
            15 soniya ichida imkon qadar ko‘p tanga yig‘ing! Har bir tanga 10 tangaga teng, eng ko‘pi
            bilan 1 500. Kuniga 5 marta o‘ynash mumkin.
          </p>
          <Btn onClick={start} className="mt-4 w-full">
            <span className="inline-flex items-center justify-center gap-2">
              <Play size={15} /> Boshlash
            </span>
          </Btn>
        </div>
      )}

      {phase === 'playing' && (
        <div
          ref={areaRef}
          className="relative h-72 overflow-hidden rounded-2xl border border-gold-500/25 bg-navy-900/80"
        >
          {coins.map((c) => (
            <button
              key={c.id}
              onClick={() => pop(c)}
              style={{ left: c.x, top: c.y }}
              className="absolute flex h-11 w-11 animate-fade-up items-center justify-center rounded-full bg-gradient-to-br from-gold-200 to-gold-500 text-lg font-extrabold text-navy-900 shadow-lg"
            >
              ⭐
            </button>
          ))}
        </div>
      )}

      {phase === 'done' && (
        <div className="rounded-2xl border border-gold-500/20 bg-navy-900/60 p-4 text-center">
          <p className="text-3xl font-extrabold text-gold-300">{score} ⭐</p>
          <p className="mt-1 text-sm text-slate-300">
            Yig‘ilgan mukofot: <b className="text-gold-300">{Math.min(score * 10, 1500)}</b> tanga
          </p>
          {saved === true && <p className="mt-2 text-xs text-emerald-300">Mukofot balansga qo‘shildi!</p>}
          {saved === false && (
            <p className="mt-2 text-xs text-red-300">Mukofotni saqlashda xatolik yuz berdi</p>
          )}
          <div className="mt-4 flex gap-2">
            <Btn variant="ghost" className="flex-1" onClick={start}>
              <span className="inline-flex items-center justify-center gap-2">
                <RotateCcw size={14} /> Yana o‘ynash
              </span>
            </Btn>
            <Btn className="flex-1" disabled={saving || score === 0 || saved === true} onClick={finish}>
              {saving ? 'Saqlanmoqda...' : 'Mukofot olish'}
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}
