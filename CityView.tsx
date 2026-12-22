import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  MapPin,
  Crown,
  BadgeCheck,
  Hammer,
  Pencil,
  Navigation,
  Gem,
} from 'lucide-react';
import { createCity, type CityHandle } from '@/lib/city';
import { api } from '@/lib/api';
import {
  BUILDING_META,
  displayName,
  formatFull,
  hourlyIncome,
  upgradeCost,
  type Player,
  type Property,
} from '@/lib/types';
import { haptic } from '@/lib/telegram';
import { Btn, LevelDots, Sheet } from './ui';

interface Props {
  properties: Property[];
  players: Player[];
  me: Player | null;
  onBuy: (prop: Property) => Promise<void>;
  onUpgrade: (prop: Property) => Promise<void>;
  onRename: (prop: Property, name: string) => Promise<void>;
}

export function CityView({ properties, players, me, onBuy, onUpgrade, onRename }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<CityHandle | null>(null);
  const [selected, setSelected] = useState<Property | null>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const playerById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const handle = createCity(mount, properties, players, {
      myPlayerId: me?.id ?? null,
      onPropertyClick: (prop) => {
        haptic('light');
        setEditingName(false);
        setSelected(prop);
      },
    });
    cityRef.current = handle;
    return () => {
      handle.dispose();
      cityRef.current = null;
    };
  }, [properties, players, me?.id]);

  function focusProp(prop: Property) {
    cityRef.current?.focus(prop.grid_x, prop.grid_y);
    setSelected(prop);
    setEditingName(false);
  }

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const propMatches: Property[] = properties.filter(
      (p) =>
        (p.custom_name || '').toLowerCase().includes(q) ||
        BUILDING_META[p.building_type].label.toLowerCase().includes(q)
    );
    const playerMatches = players.filter(
      (p) => p.username.toLowerCase().includes(q) || (p.custom_name || '').toLowerCase().includes(q)
    );
    const ownedByMatch = new Set(playerMatches.map((p) => p.id));
    const theirProps = properties.filter((p) => p.owner_id && ownedByMatch.has(p.owner_id));
    const seen = new Set<string>();
    return [...propMatches, ...theirProps]
      .filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
      .slice(0, 30);
  }, [query, properties, players]);

  const owner = selected?.owner_id ? playerById.get(selected.owner_id) ?? null : null;
  const isMine = !!(me && selected && selected.owner_id === me.id);
  const available = !!selected && selected.owner_id === null;
  const canAfford = !!me && !!selected && me.balance >= selected.base_price;
  const atMax = !!selected && selected.level >= 5;

  async function act(fn: () => Promise<void>) {
    setBusyAction(true);
    try {
      await fn();
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div className="absolute inset-0">
      <div ref={mountRef} className="absolute inset-0" />

      {/* search bar */}
      <div className="pointer-events-none absolute left-0 right-0 top-3 z-20 px-4">
        <div className="pointer-events-auto mx-auto max-w-md">
          <div className="flex items-center gap-2 rounded-2xl border border-gold-500/25 bg-navy-800/90 px-4 py-2.5 shadow-lg backdrop-blur">
            <Search size={16} className="shrink-0 text-gold-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchOpen(true)}
              placeholder="Shahar bo‘ylab qidirish..."
              className="w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-400"
            />
            {query && (
              <button onClick={() => setQuery('')} className="text-xs text-slate-400">
                ✕
              </button>
            )}
          </div>
          {searchOpen && query && (
            <div className="mt-2 max-h-64 overflow-y-auto rounded-2xl border border-gold-500/20 bg-navy-800/95 p-1.5 shadow-xl backdrop-blur no-scrollbar">
              {results.length === 0 && (
                <p className="px-3 py-3 text-sm text-slate-400">Hech narsa topilmadi</p>
              )}
              {results.map((p) => {
                const propOwner = p.owner_id ? playerById.get(p.owner_id) : null;
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      focusProp(p);
                      setSearchOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-navy-700/60"
                  >
                    <MapPin size={15} className="shrink-0 text-gold-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-100">
                        {p.custom_name || BUILDING_META[p.building_type].label}
                      </span>
                      <span className="block truncate text-xs text-slate-400">
                        {propOwner ? `@${propOwner.username} • ` : 'Sotuvda • '}
                        {BUILDING_META[p.building_type].label}
                      </span>
                    </span>
                    <LevelDots level={p.level} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* legend */}
      <div className="pointer-events-none absolute bottom-24 left-4 z-10 rounded-xl border border-gold-500/15 bg-navy-900/70 px-3 py-2 text-[10px] leading-relaxed text-slate-300/80 backdrop-blur">
        <p className="font-semibold text-gold-300/90">Qanday o‘ynash</p>
        <p>Bino tanlash uchun bosing</p>
        <p>Siljitish — xarita, chimchilash — zoom</p>
      </div>

      {/* fly-to button */}
      {selected && (
        <button
          onClick={() => selected && cityRef.current?.focus(selected.grid_x, selected.grid_y)}
          className="ghost-btn absolute bottom-24 right-4 z-10 rounded-full p-3"
          aria-label="Binoga o‘tish"
        >
          <Navigation size={18} />
        </button>
      )}

      {selected && (
        <Sheet
          title={selected.custom_name || BUILDING_META[selected.building_type].label}
          onClose={() => {
            setSelected(null);
            setEditingName(false);
          }}
        >
          {selected && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-gold-500/15 bg-navy-900/60 px-4 py-3">
                <div>
                  <p className="text-xs text-slate-400">Turi</p>
                  <p className="text-sm font-bold text-slate-100">
                    {BUILDING_META[selected.building_type].label}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-400">Daraja</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-100">{selected.level}</span>
                    <LevelDots level={selected.level} />
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-400">Soatlik daromad</p>
                  <p className="flex items-center justify-end gap-1 text-sm font-bold text-gold-300">
                    <Gem size={12} /> {formatFull(hourlyIncome(selected))}
                  </p>
                </div>
              </div>

              {/* owner / price block */}
              {owner && (
                <div className="flex items-center gap-3 rounded-xl border border-gold-500/15 bg-navy-900/60 px-4 py-3">
                  <Crown size={18} className="shrink-0 text-gold-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-100">{displayName(owner)}</p>
                    <p className="text-xs text-slate-400">@{owner.username}</p>
                  </div>
                  {owner.id === me?.id && <BadgeCheck size={18} className="text-gold-400" />}
                </div>
              )}

              {available && (
                <div className="rounded-xl border border-gold-500/25 bg-gradient-to-br from-gold-500/10 to-transparent px-4 py-3">
                  <p className="text-xs text-slate-300">Sotuvda</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-lg font-extrabold text-gold-300">
                    <Gem size={16} /> {formatFull(selected.base_price)}
                  </p>
                  {!canAfford && me && (
                    <p className="mt-1 text-xs text-red-300">Balansda mablag‘ yetarli emas</p>
                  )}
                </div>
              )}

              {/* actions */}
              {available && me && (
                <Btn
                  onClick={() =>
                    act(async () => {
                      await onBuy(selected);
                      setSelected(null);
                    })
                  }
                  disabled={busyAction || !canAfford}
                  className="w-full"
                >
                  {busyAction ? 'Amal bajarilmoqda...' : 'Sotib olish'}
                </Btn>
              )}

              {isMine && (
                <div className="space-y-3">
                  {editingName ? (
                    <div className="space-y-2">
                      <input
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        maxLength={30}
                        placeholder="Bino nomi (masalan: Yulduz Plaza)"
                        className="w-full rounded-xl border border-gold-500/20 bg-navy-900/70 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-gold-500/50"
                      />
                      <div className="flex gap-2">
                        <Btn
                          variant="ghost"
                          className="flex-1"
                          onClick={() => setEditingName(false)}
                        >
                          Bekor qilish
                        </Btn>
                        <Btn
                          className="flex-1"
                          disabled={busyAction || nameDraft.trim().length < 1}
                          onClick={() =>
                            act(async () => {
                              await onRename(selected, nameDraft.trim());
                              setEditingName(false);
                            })
                          }
                        >
                          Saqlash
                        </Btn>
                      </div>
                    </div>
                  ) : (
                    <Btn
                      variant="ghost"
                      className="w-full"
                      onClick={() => {
                        setNameDraft(selected.custom_name || '');
                        setEditingName(true);
                      }}
                    >
                      <span className="inline-flex items-center justify-center gap-2">
                        <Pencil size={14} /> Binoga nom berish
                      </span>
                    </Btn>
                  )}

                  <div className="rounded-xl border border-gold-500/15 bg-navy-900/60 px-4 py-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-300">Yangilash narxi</span>
                      <span className="flex items-center gap-1 font-bold text-gold-300">
                        <Gem size={12} /> {formatFull(upgradeCost(selected))}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-sm">
                      <span className="text-slate-300">Yangilangach daromad</span>
                      <span className="font-bold text-emerald-300">
                        +{formatFull(hourlyIncome(selected) + BUILDING_META[selected.building_type].rate)}{' '}
                        /soat
                      </span>
                    </div>
                  </div>

                  <Btn
                    onClick={() =>
                      act(async () => {
                        await onUpgrade(selected);
                      })
                    }
                    disabled={busyAction || atMax || me.balance < upgradeCost(selected)}
                    className="w-full"
                  >
                    <span className="inline-flex items-center justify-center gap-2">
                      <Hammer size={14} />
                      {atMax ? 'Maksimal daraja' : 'Binoni yangilash'}
                    </span>
                  </Btn>
                </div>
              )}

              {!me && (
                <p className="text-center text-sm text-slate-400">
                  Sotib olish uchun avval shaharga kirishingiz kerak
                </p>
              )}
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}
