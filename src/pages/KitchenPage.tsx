import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Volume2,
  VolumeX,
  UtensilsCrossed,
} from 'lucide-react';
import { db } from '@/lib/db';
import { advanceKotStatus } from '@/lib/dataLayer';
import { itemLabel, t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Kot, KotStatus } from '@/types/domain';

type FilterTab = 'all' | 'new' | 'cooking' | 'ready';

function playKotChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [660, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.3);
    });
  } catch {
    // Ignore audio context errors when browser blocks autoplay
  }
}

function formatElapsed(createdAt: string, nowMs: number): { text: string; mins: number } {
  const start = new Date(createdAt).getTime();
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    text: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    mins,
  };
}

export function KitchenPage() {
  const restaurantId = useAppStore((s) => s.restaurantId);
  const lang = useAppStore((s) => s.language);
  const soundEnabled = useAppStore((s) => s.soundEnabled);
  const toggleSound = useAppStore((s) => s.toggleSound);

  const [filter, setFilter] = useState<FilterTab>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const seenKotIdsRef = useRef<Set<string> | null>(null);

  const allKots = useLiveQuery(
    async () => {
      if (!restaurantId) return [];
      const rows = await db.kots.where('restaurant_id').equals(restaurantId).toArray();
      return rows.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    },
    [restaurantId],
    []
  );

  // Tick every second for elapsed mm:ss timer
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Play chime when a new KOT arrives after initial mount
  useEffect(() => {
    if (!allKots) return;
    const newIds = allKots.filter((k) => k.status === 'new').map((k) => k.id);
    if (seenKotIdsRef.current === null) {
      seenKotIdsRef.current = new Set(newIds);
      return;
    }
    let hasBrandNew = false;
    for (const id of newIds) {
      if (!seenKotIdsRef.current.has(id)) {
        hasBrandNew = true;
        seenKotIdsRef.current.add(id);
      }
    }
    if (hasBrandNew && soundEnabled) {
      playKotChime();
    }
  }, [allKots, soundEnabled]);

  const counts = useMemo(() => {
    const list = allKots ?? [];
    const newCount = list.filter((k) => k.status === 'new').length;
    const cookingCount = list.filter((k) => k.status === 'cooking').length;
    const readyCount = list.filter((k) => k.status === 'ready').length;
    return {
      all: newCount + cookingCount + readyCount,
      new: newCount,
      cooking: cookingCount,
      ready: readyCount,
    };
  }, [allKots]);

  const visibleKots = useMemo(() => {
    const list = allKots ?? [];
    if (filter === 'all') return list.filter((k) => k.status !== 'served');
    return list.filter((k) => k.status === filter);
  }, [allKots, filter]);

  const handleAdvance = async (kot: Kot) => {
    let next: KotStatus | null = null;
    if (kot.status === 'new') next = 'cooking';
    else if (kot.status === 'cooking') next = 'ready';
    else if (kot.status === 'ready') next = 'served';
    if (!next) return;
    await advanceKotStatus(kot.id, next);
  };

  const tabs: { id: FilterTab; label: string; count: number }[] = [
    { id: 'all', label: t('all', lang), count: counts.all },
    { id: 'new', label: t('kotNew', lang), count: counts.new },
    { id: 'cooking', label: t('kotCooking', lang), count: counts.cooking },
    { id: 'ready', label: t('kotReady', lang), count: counts.ready },
  ];

  const getStatusMeta = (status: KotStatus) => {
    if (status === 'new') {
      return {
        label: t('kotNew', lang),
        badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#B45309]/30',
        headerBorder: 'border-t-4 border-t-[#B45309]',
        btnLabel: lang === 'hi' ? 'बनाना शुरू करें' : 'Start Cooking',
        btnClass: 'bg-[#C2410C] hover:bg-[#9A3412] text-white',
        BtnIcon: Flame,
      };
    }
    if (status === 'cooking') {
      return {
        label: t('kotCooking', lang),
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C] border-[#C2410C]/30',
        headerBorder: 'border-t-4 border-t-[#C2410C]',
        btnLabel: lang === 'hi' ? 'तैयार हो गया' : 'Mark Ready',
        btnClass: 'bg-[#15803D] hover:bg-[#166534] text-white',
        BtnIcon: CheckCircle2,
      };
    }
    return {
      label: t('kotReady', lang),
      badgeClass: 'bg-[#F0FDF4] text-[#15803D] border-[#15803D]/30',
      headerBorder: 'border-t-4 border-t-[#15803D]',
      btnLabel: lang === 'hi' ? 'दिया गया (Served)' : 'Mark Served',
      btnClass: 'bg-[#1C1917] hover:bg-[#292524] text-white',
      BtnIcon: UtensilsCrossed,
    };
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ChefHat className="h-6 w-6 text-[#C2410C]" />
          <h1 className="text-xl font-bold text-[#1C1917]">
            {t('navKitchen', lang)} (KDS)
          </h1>
        </div>

        <button
          type="button"
          onClick={toggleSound}
          className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${
            soundEnabled
              ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
              : 'border-[#E7E5E4] bg-white text-[#57534E]'
          }`}
        >
          {soundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
          <span>{soundEnabled ? t('soundOn', lang) : t('soundOff', lang)}</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
        {tabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`inline-flex min-h-[48px] flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 rounded-xl border px-1.5 sm:px-4 py-1 text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? 'border-[#C2410C] bg-[#C2410C] text-white'
                  : 'border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#FAFAF9]'
              }`}
            >
              <span className="truncate max-w-full">{tab.label}</span>
              <span
                className={`rounded-full px-1.5 sm:px-2 py-0.5 text-[11px] sm:text-xs font-bold tabular-nums leading-none ${
                  active ? 'bg-white/20 text-white' : 'bg-[#FAFAF9] text-[#57534E]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* KOT Cards Grid */}
      {visibleKots.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#E7E5E4] bg-white px-6 py-16 text-center">
          <ChefHat className="mb-3 h-10 w-10 text-[#57534E]" />
          <p className="text-base font-semibold text-[#1C1917]">{t('noActiveKots', lang)}</p>
          <p className="mt-1 text-sm text-[#57534E]">
            {lang === 'hi'
              ? 'नया ऑर्डर किचन भेजने पर यहाँ दिखेगा'
              : 'New KOTs sent from Tables or Orders will appear here'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleKots.map((kot) => {
            const meta = getStatusMeta(kot.status);
            const elapsed = formatElapsed(kot.created_at, nowMs);
            const isDelayed = elapsed.mins >= 15 && kot.status !== 'ready';
            const BtnIcon = meta.BtnIcon;

            return (
              <article
                key={kot.id}
                className={`flex flex-col justify-between overflow-hidden rounded-xl border border-[#E7E5E4] bg-white shadow-xs ${meta.headerBorder}`}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-[#E7E5E4] px-4 py-3">
                    <div>
                      <div className="text-xs font-semibold text-[#57534E] tabular-nums">
                        KOT #{kot.number}
                      </div>
                      <h2 className="text-lg font-bold text-[#1C1917]">{kot.table_label}</h2>
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-bold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${
                          isDelayed
                            ? 'bg-[#FEF2F2] text-[#B91C1C]'
                            : 'bg-[#FAFAF9] text-[#57534E]'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>{elapsed.text}</span>
                      </span>
                    </div>
                  </div>

                  {/* Items List */}
                  <ul className="divide-y divide-[#E7E5E4] px-4 py-2">
                    {kot.items.map((item, idx) => (
                      <li key={`${kot.id}-${idx}`} className="py-2.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <div className="text-base font-semibold text-[#1C1917]">
                            <span>{itemLabel(item, lang)}</span>
                            {item.variant_label && (
                              <span className="ml-1.5 text-sm font-medium text-[#57534E]">
                                ({item.variant_label})
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 rounded-lg bg-[#FAFAF9] border border-[#E7E5E4] px-2.5 py-0.5 text-lg font-bold text-[#1C1917] tabular-nums">
                            ×{item.qty}
                          </span>
                        </div>
                        {item.note && (
                          <p className="mt-1 inline-block rounded-md bg-[#FFFBEB] px-2 py-0.5 text-sm font-medium text-[#B45309]">
                            {lang === 'hi' ? 'नोट: ' : 'Note: '}
                            {item.note}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Big Tap Advance Button */}
                {kot.status !== 'served' && (
                  <div className="border-t border-[#E7E5E4] p-3">
                    <button
                      type="button"
                      onClick={() => void handleAdvance(kot)}
                      className={`inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-bold transition-colors ${meta.btnClass}`}
                    >
                      <BtnIcon className="h-5 w-5" />
                      <span>{meta.btnLabel}</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
