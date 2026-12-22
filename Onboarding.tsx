import { useState } from 'react';
import { Building2, Gift } from 'lucide-react';
import { api } from '@/lib/api';
import type { Player } from '@/lib/types';
import { haptic } from '@/lib/telegram';

export function Onboarding({
  onDone,
  onPlayersRefresh,
}: {
  onDone: (p: Player) => void;
  onPlayersRefresh: () => void;
}) {
  const [username, setUsername] = useState('');
  const [referral, setReferral] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setError('');
    if (username.trim().length < 3) {
      setError('Foydalanuvchi nomi kamida 3 belgi bo‘lsin');
      return;
    }
    setBusy(true);
    try {
      const player = await api.createPlayer(username.trim(), referral.trim() || null);
      haptic('success');
      onPlayersRefresh();
      onDone(player);
    } catch (e) {
      haptic('error');
      setError(e instanceof Error ? e.message : 'Xatolik yuz berdi');
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 text-center">
      <div className="animate-pulse-gold mb-5 flex h-20 w-20 items-center justify-center rounded-3xl border border-gold-500/40 bg-navy-700">
        <Building2 size={38} className="text-gold-400" />
      </div>
      <h1 className="gold-text text-4xl font-extrabold tracking-wide">ASTERON</h1>
      <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-300/80">
        Virtual shahriga xush kelibsiz. Binolar sotib oling, daromad yig‘ing va shaharchangizni
        kengaytiring.
      </p>

      <div className="card mt-8 w-full max-w-sm p-5 text-left">
        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gold-300/80">
          Foydalanuvchi nomi
        </label>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="masalan: bekzod_uz"
          maxLength={20}
          autoCapitalize="none"
          className="w-full rounded-xl border border-gold-500/20 bg-navy-900/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-gold-500/50"
        />
        <label className="mb-1.5 mt-4 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gold-300/80">
          <Gift size={12} /> Taklif kodi (ixtiyoriy)
        </label>
        <input
          value={referral}
          onChange={(e) => setReferral(e.target.value.toUpperCase())}
          placeholder="ABC12345"
          maxLength={8}
          className="w-full rounded-xl border border-gold-500/20 bg-navy-900/70 px-4 py-3 text-sm uppercase tracking-widest text-slate-100 outline-none placeholder:text-slate-500 focus:border-gold-500/50"
        />
        <p className="mt-2 text-xs text-slate-400">
          Kod kiritgan do‘stingiz uchun 5 000, sizga 3 000 tanga bonus!
        </p>

        {error && (
          <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}

        <button
          onClick={submit}
          disabled={busy}
          className="gold-btn mt-5 w-full rounded-xl py-3.5 text-sm font-extrabold"
        >
          {busy ? 'Yuklanmoqda...' : 'Shaharga kirish'}
        </button>
      </div>
    </div>
  );
}
