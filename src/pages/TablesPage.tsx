import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, ShoppingBag, Users, LayoutGrid } from 'lucide-react';
import { db } from '@/lib/db';
import {
  addDiningTable,
  createParcelOrder,
  getOrCreateTableOrder,
} from '@/lib/dataLayer';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { DiningTable, TableStatus } from '@/types/domain';
import { Badge, Button, EmptyState, Modal } from '@/components/ui/Primitives';

const DEFAULT_AREAS = ['Hall', 'Bahar', 'AC'];

const STATUS_STYLES: Record<
  TableStatus,
  { card: string; badge: 'success' | 'primary' | 'warning' }
> = {
  free: {
    card: 'bg-surface border-border hover:border-success',
    badge: 'success',
  },
  occupied: {
    card: 'bg-primary-soft border-primary/40 hover:border-primary',
    badge: 'primary',
  },
  bill_pending: {
    card: 'bg-warning-soft border-warning/40 hover:border-warning',
    badge: 'warning',
  },
};

export function TablesPage() {
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const language = useAppStore((s) => s.language);

  const [selectedArea, setSelectedArea] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArea, setNewArea] = useState('Hall');
  const [newSeats, setNewSeats] = useState('4');

  const isOwner = currentUser?.role === 'owner';

  const tables =
    useLiveQuery(
      () =>
        restaurantId
          ? db.dining_tables
              .where('restaurant_id')
              .equals(restaurantId)
              .toArray()
              .then((rows) =>
                rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
              )
          : [],
      [restaurantId]
    ) ?? [];

  const areas = useMemo(() => {
    const set = new Set<string>(DEFAULT_AREAS);
    tables.forEach((tb) => {
      if (tb.area.trim()) set.add(tb.area.trim());
    });
    return Array.from(set);
  }, [tables]);

  const filteredTables =
    selectedArea === 'ALL'
      ? tables
      : tables.filter((tb) => tb.area.toLowerCase() === selectedArea.toLowerCase());

  const statusLabel = (status: TableStatus) => {
    if (status === 'free') return t('tableFree', language);
    if (status === 'occupied') return t('tableOccupied', language);
    return t('tableBillPending', language);
  };

  const handleOpenTable = async (table: DiningTable) => {
    if (!restaurantId || busyId) return;
    setBusyId(table.id);
    try {
      const order = await getOrCreateTableOrder({
        restaurantId,
        tableId: table.id,
        createdBy: currentUser?.name ?? 'Staff',
      });
      navigate(`/order/${order.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleNewParcel = async () => {
    if (!restaurantId || busyId) return;
    setBusyId('parcel');
    try {
      const order = await createParcelOrder({
        restaurantId,
        createdBy: currentUser?.name ?? 'Staff',
      });
      navigate(`/order/${order.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleAddTable = async () => {
    if (!restaurantId || !newName.trim()) return;
    await addDiningTable({
      restaurantId,
      name: newName.trim(),
      area: newArea.trim() || 'Hall',
      seats: Number.parseInt(newSeats, 10) || 4,
    });
    setNewName('');
    setNewSeats('4');
    setAddModalOpen(false);
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t('navTables', language)}</h1>
          <p className="text-sm text-muted">
            {tables.filter((tb) => tb.status !== 'free').length} / {tables.length}{' '}
            {language === 'hi' ? 'चालू' : 'active'}
          </p>
        </div>
        {isOwner && (
          <Button variant="secondary" onClick={() => setAddModalOpen(true)}>
            <Plus className="w-5 h-5" />
            <span>{t('addTable', language)}</span>
          </Button>
        )}
      </div>

      {/* Area filter chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setSelectedArea('ALL')}
          className={[
            'min-h-[48px] px-4 rounded-xl border text-base font-semibold whitespace-nowrap cursor-pointer shrink-0 transition-colors',
            selectedArea === 'ALL'
              ? 'bg-primary text-white border-primary'
              : 'bg-surface text-ink border-border hover:bg-bg',
          ].join(' ')}
        >
          {t('all', language)} ({tables.length})
        </button>
        {areas.map((area) => {
          const count = tables.filter((tb) => tb.area.toLowerCase() === area.toLowerCase()).length;
          const active = selectedArea === area;
          return (
            <button
              key={area}
              type="button"
              onClick={() => setSelectedArea(area)}
              className={[
                'min-h-[48px] px-4 rounded-xl border text-base font-semibold whitespace-nowrap cursor-pointer shrink-0 transition-colors',
                active
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface text-ink border-border hover:bg-bg',
              ].join(' ')}
            >
              {area} ({count})
            </button>
          );
        })}
      </div>

      {/* Table grid */}
      {filteredTables.length === 0 ? (
        <EmptyState
          icon={<LayoutGrid className="w-10 h-10" />}
          title={language === 'hi' ? 'इस एरिया में कोई टेबल नहीं' : 'No tables in this area'}
          action={
            isOwner ? (
              <Button variant="primary" onClick={() => setAddModalOpen(true)}>
                <Plus className="w-5 h-5" />
                <span>{t('addTable', language)}</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {filteredTables.map((tb) => {
            const st = STATUS_STYLES[tb.status];
            return (
              <button
                key={tb.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => handleOpenTable(tb)}
                className={[
                  'p-4 rounded-xl border text-left min-h-[120px] flex flex-col justify-between cursor-pointer transition-colors disabled:opacity-60',
                  st.card,
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <span className="text-xl font-bold text-ink">{tb.name}</span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted shrink-0">
                    <Users className="w-3.5 h-3.5" />
                    <span className="tabular-nums">{tb.seats}</span>
                  </span>
                </div>
                <div className="text-xs font-semibold text-muted">{tb.area}</div>
                <div className="mt-2">
                  <Badge variant={st.badge}>{statusLabel(tb.status)}</Badge>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Big Bottom Fixed New Parcel CTA */}
      <div className="fixed bottom-[64px] md:bottom-0 left-0 md:left-60 right-0 z-20 p-3 bg-surface border-t border-border">
        <div className="max-w-6xl mx-auto">
          <Button
            variant="primary"
            size="lg"
            fullWidth
            disabled={busyId !== null}
            onClick={handleNewParcel}
          >
            <ShoppingBag className="w-6 h-6" />
            <span>{t('newParcel', language)}</span>
          </Button>
        </div>
      </div>

      {/* Add Table Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title={t('addTable', language)}
        closeLabel={t('close', language)}
        footer={
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" onClick={() => setAddModalOpen(false)}>
              {t('cancel', language)}
            </Button>
            <Button variant="primary" onClick={handleAddTable} disabled={!newName.trim()}>
              {t('save', language)}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-ink mb-1">
              {language === 'hi' ? 'टेबल नाम (जैसे T9)' : 'Table Name (e.g. T9)'}
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
              placeholder="T9"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-ink mb-1">
                {language === 'hi' ? 'एरिया' : 'Area'}
              </label>
              <select
                value={newArea}
                onChange={(e) => setNewArea(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
              >
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-ink mb-1">
                {language === 'hi' ? 'सीटें' : 'Seats'}
              </label>
              <input
                type="number"
                min="1"
                max="20"
                value={newSeats}
                onChange={(e) => setNewSeats(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base tabular-nums"
              />
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
