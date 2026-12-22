import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Map as MapIcon,
  Wallet,
  ListChecks,
  TrendingUp,
  Users,
  Play,
  Gem,
  Crown,
  Sparkles,
  Pencil,
  Copy,
  Check,
  Share2,
  LogOut,
} from 'lucide-react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import {
  BUILDING_META,
  displayName,
  formatFull,
  formatShort,
  hourlyIncome,
  type Player,
  type Property,
  type Transaction,
} from '@/lib/types';
import { initTelegram, haptic, tg } from '@/lib/telegram';
import { Onboarding } from '@/components/Onboarding';
import { CityView } from '@/components/CityView';
import { CoinRush } from '@/components/CoinRush';
import { Btn, Sheet } from '@/components/ui';

type Tab = 'map' | 'wallet' | 'tasks' | 'invest' | 'referral';

const MY_PLAYER_KEY = 'asteron_player_id';

export default function App() {
  const [tab, setTab] = useState<Tab>('map');
  const [me, setMe] = useState<Player | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);
  const [gameSheet, setGameSheet] = useState(false);
  const [profileSheet, setProfileSheet] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [copied, setCopied] = useState(false);

  const myProps = useMemo(
    () => (me ? properties.filter((p) => p.owner_id === me.id) : []),
    [properties, me]
  );
  const totalIncome = useMemo(
    () => myProps.reduce((sum, p) => sum + hourlyIncome(p), 0),
    [myProps]
  );
  const portfolioValue = useMemo(
    () => myProps.reduce((sum, p) => sum + p.base_price + upgradeCostSum(p), 0),
    [myProps]
  );

  const showToast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  const refreshPlayers = useCallback(async () => {
    try {
      setPlayers(await api.fetchPlayers());
    } catch {
      /* city still renders with cached list */
    }
  }, []);

  const refreshMe = useCallback(async (id: string) => {
    const p = await api.getPlayer(id);
    if (p) setMe(p);
    return p;
  }, []);

  const refreshTransactions = useCallback(async (id: string) => {
    try {
      setTransactions(await api.fetchTransactions(id));
    } catch {
      /* non-critical */
    }
  }, []);

  useEffect(() => {
    initTelegram();
    (async () => {
      try {
        const [props, pls] = await Promise.all([api.fetchProperties(), api.fetchPlayers()]);
        setProperties(props);
        setPlayers(pls);
        const savedId = localStorage.getItem(MY_PLAYER_KEY);
        if (savedId) {
          const p = await api.getPlayer(savedId);
          if (p) setMe(p);
          else localStorage.removeItem(MY_PLAYER_KEY);
        }
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Ma’lumotlarni yuklashda xatolik');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Realtime updates so the city feels alive
  useEffect(() => {
    const channel = supabase
      .channel('asteron-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'properties' }, (payload) => {
        setProperties((prev) => {
          const next = [...prev];
          const idx = next.findIndex((p) => p.id === (payload.new as Property).id);
          const row = payload.new as Property;
          if (idx >= 0 && row.id) next[idx] = { ...next[idx], ...row };
          return next;
        });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const requireMe = useCallback((): Player | null => {
    if (!me) {
      showToast('Avval shaharga kiring', 'err');
      return null;
    }
    return me;
  }, [me, showToast]);

  const handleBuy = useCallback(
    async (prop: Property) => {
      const p = requireMe();
      if (!p) return;
      try {
        const updated = await api.purchase(p.id, prop.id);
        setMe(updated);
        setProperties((prev) =>
          prev.map((x) => (x.id === prop.id ? { ...x, owner_id: updated.id, owned_at: new Date().toISOString() } : x))
        );
        haptic('success');
        showToast('Mulk sotib olindi!');
        void refreshTransactions(updated.id);
      } catch (e) {
        haptic('error');
        showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
      }
    },
    [requireMe, refreshTransactions, showToast]
  );

  const handleUpgrade = useCallback(
    async (prop: Property) => {
      const p = requireMe();
      if (!p) return;
      try {
        const updated = await api.upgrade(p.id, prop.id);
        setMe(updated);
        setProperties((prev) =>
          prev.map((x) => (x.id === prop.id ? { ...x, level: x.level + 1, updated_at: new Date().toISOString() } : x))
        );
        haptic('success');
        showToast('Bino yangilandi!');
        void refreshTransactions(updated.id);
      } catch (e) {
        haptic('error');
        showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
      }
    },
    [requireMe, refreshTransactions, showToast]
  );

  const handleRename = useCallback(
    async (prop: Property, name: string) => {
      const p = requireMe();
      if (!p) return;
      try {
        await api.setPropertyName(p.id, prop.id, name);
        setProperties((prev) =>
          prev.map((x) => (x.id === prop.id ? { ...x, custom_name: name } : x))
        );
        haptic('success');
        showToast('Bino nomi saqlandi');
        void refreshMe(p.id);
      } catch (e) {
        showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
      }
    },
    [requireMe, refreshMe, showToast]
  );

  const handleCollect = useCallback(async () => {
    const p = requireMe();
    if (!p) return;
    try {
      const updated = await api.collectIncome(p.id);
      setMe(updated);
      haptic('success');
      showToast(`Daromad yig‘ildi: +${formatFull(updated.balance - p.balance)} tanga`);
      void refreshTransactions(updated.id);
    } catch (e) {
      haptic('error');
      showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
    }
  }, [requireMe, refreshTransactions, showToast]);

  const handleTask = useCallback(
    async (taskKey: string) => {
      const p = requireMe();
      if (!p) return;
      try {
        const updated = await api.claimTask(p.id, taskKey);
        setMe(updated);
        haptic('success');
        showToast('Vazifa mukofoti olindi!');
        void refreshTransactions(updated.id);
      } catch (e) {
        haptic('error');
        showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
      }
    },
    [requireMe, refreshTransactions, showToast]
  );

  const handleMinigame = useCallback(
    async (score: number): Promise<boolean> => {
      const p = requireMe();
      if (!p) return false;
      try {
        const updated = await api.claimMinigame(p.id, score);
        setMe(updated);
        haptic('success');
        void refreshTransactions(updated.id);
        return true;
      } catch (e) {
        showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
        return false;
      }
    },
    [requireMe, showToast]
  );

  const handleSaveName = useCallback(async () => {
    const p = requireMe();
    if (!p) return;
    try {
      await api.renamePlayer(p.id, nameDraft.trim());
      await refreshMe(p.id);
      haptic('success');
      showToast('Ism saqlandi');
      setProfileSheet(false);
      void refreshPlayers();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Xatolik', 'err');
    }
  }, [nameDraft, refreshMe, refreshPlayers, requireMe, showToast]);

  function logout() {
    localStorage.removeItem(MY_PLAYER_KEY);
    setMe(null);
    setProfileSheet(false);
    setTab('map');
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy-900">
        <div className="text-center">
          <div className="animate-pulse-gold mx-auto mb-4 h-14 w-14 rounded-2xl border border-gold-500/40 bg-navy-700" />
          <p className="gold-text text-2xl font-extrabold tracking-widest">ASTERON</p>
          <p className="mt-2 text-sm text-slate-400">Shahar yuklanmoqda...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy-900 px-6 text-center">
        <div>
          <p className="gold-text text-2xl font-extrabold tracking-widest">ASTERON</p>
          <p className="mt-3 text-sm text-slate-300">{loadError}</p>
          <Btn className="mt-5" onClick={() => window.location.reload()}>
            Qayta yuklash
          </Btn>
        </div>
      </div>
    );
  }

  return (
    <div className="relative mx-auto flex h-screen max-w-md flex-col overflow-hidden bg-navy-900">
      {/* top bar */}
      <header className="z-30 flex items-center gap-2 border-b border-gold-500/15 bg-navy-800/90 px-4 py-2.5 backdrop-blur">
        <button
          onClick={() => {
            setNameDraft(me?.custom_name || '');
            setProfileSheet(true);
          }}
          className="flex items-center gap-2"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold-500/40 bg-navy-700 text-gold-400">
            <Crown size={16} />
          </span>
          <span className="text-left">
            <span className="block text-sm font-bold leading-tight text-slate-100">
              {me ? displayName(me) : 'Mehmon'}
            </span>
            <span className="block text-[11px] leading-tight text-slate-400">
              {me ? `@${me.username}` : 'Kirish kerak'}
            </span>
          </span>
        </button>
        <div className="ml-auto flex items-center gap-2">
          <div className="animate-pulse-gold flex items-center gap-1.5 rounded-xl border border-gold-500/30 bg-navy-700/80 px-3 py-1.5">
            <Gem size={14} className="text-gold-400" />
            <span className="text-sm font-extrabold text-gold-300">
              {me ? formatShort(me.balance) : '0'}
            </span>
          </div>
        </div>
      </header>

      {/* content */}
      <main className="relative flex-1 overflow-hidden">
        {tab === 'map' && (
          <CityView
            properties={properties}
            players={players}
            me={me}
            onBuy={handleBuy}
            onUpgrade={handleUpgrade}
            onRename={handleRename}
          />
        )}

        {tab === 'wallet' && (
          <div className="absolute inset-0 overflow-y-auto px-4 pb-6 pt-4 no-scrollbar">
            <div className="card p-5 text-center">
              <p className="text-xs uppercase tracking-wider text-slate-400">Umumiy balans</p>
              <p className="gold-text mt-1 text-4xl font-extrabold">
                {me ? formatFull(me.balance) : '0'}
              </p>
              <p className="mt-1 text-xs text-slate-400">tanga</p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-gold-500/15 bg-navy-900/60 px-3 py-2.5">
                  <p className="text-[11px] text-slate-400">Soatlik daromad</p>
                  <p className="text-sm font-bold text-emerald-300">
                    +{formatShort(totalIncome)} /soat
                  </p>
                </div>
                <div className="rounded-xl border border-gold-500/15 bg-navy-900/60 px-3 py-2.5">
                  <p className="text-[11px] text-slate-400">Binolar</p>
                  <p className="text-sm font-bold text-slate-100">{myProps.length}</p>
                </div>
              </div>
              <Btn className="mt-4 w-full" disabled={!me} onClick={handleCollect}>
                Daromadni yig‘ish
              </Btn>
            </div>

            <h3 className="mb-2 mt-6 text-sm font-bold text-gold-200">Portfel</h3>
            {myProps.length === 0 && (
              <p className="card p-4 text-sm text-slate-400">
                Hozircha binolingiz yo‘q. Xaritadan sotuvdagi binoni tanlab, sotib oling!
              </p>
            )}
            <div className="space-y-2">
              {myProps.map((p) => (
                <div
                  key={p.id}
                  className="card flex items-center gap-3 px-4 py-3"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-500/25 bg-navy-700 text-gold-400">
                    <Crown size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-100">
                      {p.custom_name || BUILDING_META[p.building_type].label}
                    </p>
                    <p className="text-xs text-slate-400">
                      {BUILDING_META[p.building_type].label} • {p.level}-daraja • +{formatShort(hourlyIncome(p))}/soat
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <h3 className="mb-2 mt-6 text-sm font-bold text-gold-200">Tranzaksiyalar</h3>
            <div className="card divide-y divide-gold-500/10">
              {transactions.length === 0 && (
                <p className="p-4 text-sm text-slate-400">Hozircha tranzaksiyalar yo‘q</p>
              )}
              {transactions.map((t) => (
                <div key={t.id} className="flex items-center justify-between px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-slate-200">
                      {t.description?.includes(':') && t.kind === 'task'
                        ? t.description.split(':').slice(1).join(':')
                        : t.description || 'Tranzaksiya'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(t.created_at).toLocaleString('uz-UZ', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <span
                    className={`ml-3 shrink-0 text-sm font-bold ${
                      t.amount >= 0 ? 'text-emerald-300' : 'text-red-300'
                    }`}
                  >
                    {t.amount >= 0 ? '+' : '−'}
                    {formatShort(Math.abs(t.amount))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'tasks' && (
          <TasksScreen me={me} onTask={handleTask} onOpenGame={() => setGameSheet(true)} />
        )}

        {tab === 'invest' && (
          <InvestScreen
            players={players}
            properties={properties}
            myPropsCount={myProps.length}
            totalIncome={totalIncome}
            portfolioValue={portfolioValue}
          />
        )}

        {tab === 'referral' && (
          <ReferralScreen me={me} copied={copied} onCopy={() => copyReferral(me, setCopied, showToast)} />
        )}
      </main>

      {/* bottom nav */}
      <nav className="z-30 grid grid-cols-5 border-t border-gold-500/15 bg-navy-800/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        {(
          [
            ['map', MapIcon, 'Xarita'],
            ['wallet', Wallet, 'Hamyon'],
            ['tasks', ListChecks, 'Vazifalar'],
            ['invest', TrendingUp, 'Investor'],
            ['referral', Users, 'Referral'],
          ] as Array<[Tab, typeof MapIcon, string]>
        ).map(([key, Icon, label]) => (
          <button
            key={key}
            onClick={() => {
              haptic('light');
              setTab(key);
            }}
            className={`flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold transition-colors ${
              tab === key ? 'text-gold-300' : 'text-slate-500'
            }`}
          >
            <Icon size={19} />
            {label}
          </button>
        ))}
      </nav>

      {/* mini-game sheet */}
      {gameSheet && (
        <Sheet title="Coin Rush — mini-o‘yin" onClose={() => setGameSheet(false)}>
          <CoinRush onFinish={handleMinigame} />
        </Sheet>
      )}

      {/* profile sheet */}
      {profileSheet && me && (
        <Sheet title="Profil" onClose={() => setProfileSheet(false)}>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gold-300/80">
                Ko‘rinadigan ism
              </label>
              <div className="flex gap-2">
                <input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={24}
                  className="w-full rounded-xl border border-gold-500/20 bg-navy-900/70 px-4 py-3 text-sm text-slate-100 outline-none focus:border-gold-500/50"
                />
                <Btn onClick={handleSaveName} disabled={nameDraft.trim().length < 2}>
                  <Pencil size={14} />
                </Btn>
              </div>
            </div>
            <div className="rounded-xl border border-gold-500/15 bg-navy-900/60 px-4 py-3 text-sm">
              <p className="text-slate-400">Foydalanuvchi nomi</p>
              <p className="font-bold text-slate-100">@{me.username}</p>
            </div>
            <Btn variant="ghost" className="w-full" onClick={logout}>
              <span className="inline-flex items-center justify-center gap-2">
                <LogOut size={14} /> Boshqa o‘yinchiga o‘tish
              </span>
            </Btn>
          </div>
        </Sheet>
      )}

      {/* toast */}
      {toast && (
        <div
          className={`animate-toast fixed left-1/2 top-16 z-[60] -translate-x-1/2 rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-xl backdrop-blur ${
            toast.kind === 'ok'
              ? 'border-gold-500/40 bg-navy-700/95 text-gold-200'
              : 'border-red-500/40 bg-red-950/90 text-red-200'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );

  function copyReferral(
    player: Player | null,
    setCopiedFlag: (v: boolean) => void,
    notify: (msg: string, kind?: 'ok' | 'err') => void
  ) {
    if (!player) return;
    const text = `ASTERON shahriga taklif qilaman! Kod: ${player.referral_code}`;
    if (tg?.openTelegramLink) {
      void text;
    }
    try {
      void navigator.clipboard.writeText(text);
      setCopiedFlag(true);
      window.setTimeout(() => setCopiedFlag(false), 2000);
      notify('Kod nusxalandi');
    } catch {
      notify('Nusxalashda xatolik', 'err');
    }
  }
}

/* ================= Tasks ================= */

function TasksScreen({
  me,
  onTask,
  onOpenGame,
}: {
  me: Player | null;
  onTask: (key: string) => void;
  onOpenGame: () => void;
}) {
  const [boughtToday, setBoughtToday] = useState(false);
  const [upgradedToday, setUpgradedToday] = useState(false);
  const [incomeToday, setIncomeToday] = useState(false);

  useEffect(() => {
    if (!me) return;
    (async () => {
      try {
        const { data } = await supabase
          .from('transactions')
          .select('kind, description, created_at')
          .eq('player_id', me.id)
          .gte('created_at', new Date().toISOString().slice(0, 10));
        const rows = (data ?? []) as Transaction[];
        setBoughtToday(rows.some((t) => t.kind === 'purchase'));
        setUpgradedToday(rows.some((t) => t.kind === 'upgrade'));
        setIncomeToday(rows.some((t) => t.kind === 'income'));
      } catch {
        /* keep defaults */
      }
    })();
  }, [me, me?.balance]);

  const tasks: Array<{ key: string; title: string; reward: number; done: boolean }> = [
    { key: 'visit', title: 'Shaharga tashrif buyurish', reward: 300, done: false },
    { key: 'income', title: 'Daromadni yig‘ib olish', reward: 500, done: incomeToday },
    { key: 'buy', title: 'Yangi mulk sotib olish', reward: 1000, done: boughtToday },
    { key: 'upgrade', title: 'Binoni yangilash', reward: 1500, done: upgradedToday },
  ];

  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6 pt-4 no-scrollbar">
      <div className="card p-5">
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-gold-400" />
          <h2 className="text-base font-bold text-gold-200">Kunlik vazifalar</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Har kuni yangilanadi. Mukofotlar balansga darhol qo‘shiladi.
        </p>
      </div>

      <div className="mt-4 space-y-2">
        {tasks.map((t) => (
          <div key={t.key} className="card flex items-center gap-3 px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold-500/30 bg-navy-700 text-gold-400">
              <Gem size={14} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-100">{t.title}</p>
              <p className="text-xs text-gold-300">+{formatFull(t.reward)} tanga</p>
            </div>
            <Btn variant={t.done ? 'ghost' : 'gold'} disabled={!me || t.done} onClick={() => onTask(t.key)}>
              {t.done ? 'Bajarildi' : 'Olish'}
            </Btn>
          </div>
        ))}
      </div>

      <div className="card mt-6 p-5">
        <div className="flex items-center gap-2">
          <Play size={18} className="text-gold-400" />
          <h2 className="text-base font-bold text-gold-200">Mini-o‘yin</h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Coin Rush — tangalarni terib, qo‘shimcha mukofot yig‘ing. Kuniga 5 marta.
        </p>
        <Btn className="mt-4 w-full" onClick={onOpenGame}>
          O‘ynash
        </Btn>
      </div>
    </div>
  );
}

/* ================= Investor center ================= */

function InvestScreen({
  players,
  properties,
  myPropsCount,
  totalIncome,
  portfolioValue,
}: {
  players: Player[];
  properties: Property[];
  myPropsCount: number;
  totalIncome: number;
  portfolioValue: number;
}) {
  const richList = useMemo(() => [...players].sort((a, b) => b.balance - a.balance).slice(0, 10), [players]);
  const ownedCount = properties.filter((p) => p.owner_id !== null).length;
  const cityValue = properties.reduce((s, p) => s + p.base_price, 0);

  const districtStats = useMemo(() => {
    const byType = new Map<string, { count: number; avg: number }>();
    for (const p of properties) {
      const s = byType.get(p.building_type) ?? { count: 0, avg: 0 };
      s.count += 1;
      byType.set(p.building_type, s);
    }
    return BUILDING_META
      ? Object.entries(BUILDING_META).map(([type, meta]) => {
          const s = byType.get(type) ?? { count: 0, avg: 0 };
          const prices = properties.filter((p) => p.building_type === type).map((p) => p.base_price);
          const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;
          return { type, label: meta.label, count: s.count, avg };
        })
      : [];
  }, [properties]);

  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6 pt-4 no-scrollbar">
      <div className="grid grid-cols-2 gap-2">
        <div className="card p-4">
          <p className="text-[11px] text-slate-400">Mening binolarim</p>
          <p className="text-xl font-extrabold text-gold-300">{myPropsCount}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] text-slate-400">Soatlik daromad</p>
          <p className="text-xl font-extrabold text-emerald-300">+{formatShort(totalIncome)}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] text-slate-400">Portfel qiymati</p>
          <p className="text-xl font-extrabold text-slate-100">{formatShort(portfolioValue)}</p>
        </div>
        <div className="card p-4">
          <p className="text-[11px] text-slate-400">Shahar aylanmasi</p>
          <p className="text-xl font-extrabold text-slate-100">{formatShort(cityValue)}</p>
        </div>
      </div>

      <h3 className="mb-2 mt-6 text-sm font-bold text-gold-200">Bozor tahlili</h3>
      <div className="card divide-y divide-gold-500/10">
        {districtStats.map((d) => (
          <div key={d.type} className="flex items-center justify-between px-4 py-3">
            <div>
              <p className="text-sm font-bold text-slate-100">{d.label}</p>
              <p className="text-xs text-slate-400">Bozorda: {d.count} dona</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-400">O‘rtacha narx</p>
              <p className="text-sm font-bold text-gold-300">{formatShort(Math.round(d.avg))}</p>
            </div>
          </div>
        ))}
      </div>

      <h3 className="mb-2 mt-6 text-sm font-bold text-gold-200">Eng boy o‘yinchilar</h3>
      <div className="card divide-y divide-gold-500/10">
        {richList.map((p, i) => (
          <div key={p.id} className="flex items-center gap-3 px-4 py-3">
            <span className="w-6 text-center text-sm font-extrabold text-gold-400">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-100">{displayName(p)}</p>
              <p className="text-xs text-slate-400">@{p.username}</p>
            </div>
            <span className="text-sm font-bold text-gold-300">{formatShort(p.balance)}</span>
          </div>
        ))}
      </div>

      <p className="mt-4 text-center text-[11px] text-slate-500">
        Shaharda {properties.length} mulk • {ownedCount} ta band • Egasiz mulklar har kuni yangilanadi
      </p>
    </div>
  );
}

/* ================= Referral ================= */

function ReferralScreen({
  me,
  copied,
  onCopy,
}: {
  me: Player | null;
  copied: boolean;
  onCopy: () => void;
}) {
  const [invited, setInvited] = useState<Player[] | null>(null);

  useEffect(() => {
    if (!me) return;
    (async () => {
      try {
        const { data } = await supabase.from('players').select('*').eq('referred_by', me.id);
        setInvited((data ?? []) as Player[]);
      } catch {
        setInvited([]);
      }
    })();
  }, [me]);

  if (!me) {
    return (
      <div className="absolute inset-0 flex items-center justify-center px-6 text-center">
        <p className="text-sm text-slate-400">
          Referral tizimidan foydalanish uchun avval shaharga kiring.
        </p>
      </div>
    );
  }

  const bonus = invited ? invited.length * 3000 : 0;

  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pb-6 pt-4 no-scrollbar">
      <div className="card p-5 text-center">
        <Users size={28} className="mx-auto text-gold-400" />
        <h2 className="mt-2 text-base font-bold text-gold-200">Do‘stlarni taklif qiling</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          Har bir do‘stingiz kodi kiritib ro‘yxatdan o‘tsa: unga 5 000, sizga 3 000 tanga bonus
          beriladi.
        </p>

        <div className="mt-4 rounded-xl border border-dashed border-gold-500/40 bg-navy-900/70 px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-slate-400">Sizning kodingiz</p>
          <p className="gold-text text-2xl font-extrabold tracking-[0.3em]">{me.referral_code}</p>
        </div>

        <div className="mt-4 flex gap-2">
          <Btn variant="ghost" className="flex-1" onClick={onCopy}>
            <span className="inline-flex items-center justify-center gap-2">
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Nusxalandi' : 'Kodni nusxalash'}
            </span>
          </Btn>
          <Btn
            className="flex-1"
            onClick={() => {
              const url = `https://t.me/share/url?url=${encodeURIComponent(window.location.href)}&text=${encodeURIComponent(
                `ASTERON shahriga taklif qilaman! Kod: ${me.referral_code}`
              )}`;
              if (tg?.openTelegramLink) tg.openTelegramLink(url);
              else window.open(url, '_blank');
            }}
          >
            <span className="inline-flex items-center justify-center gap-2">
              <Share2 size={14} /> Ulashish
            </span>
          </Btn>
        </div>
      </div>

      <div className="card mt-4 p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-400">Taklif qilingan do‘stlar</p>
            <p className="text-2xl font-extrabold text-gold-300">{invited ? invited.length : '—'}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-400">Umumiy bonus</p>
            <p className="text-2xl font-extrabold text-emerald-300">+{formatShort(bonus)}</p>
          </div>
        </div>
        {invited && invited.length > 0 && (
          <div className="mt-3 divide-y divide-gold-500/10">
            {invited.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-2">
                <span className="text-sm text-slate-200">{displayName(p)}</span>
                <span className="text-xs text-slate-500">@{p.username}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ================= helpers ================= */

function upgradeCostSum(p: Property): number {
  // invested upgrades: sum of all past upgrade costs
  let total = 0;
  for (let lvl = 1; lvl < p.level; lvl++) {
    total += Math.round(p.base_price * 0.4 * lvl);
  }
  return total;
}


