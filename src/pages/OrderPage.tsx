import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  Search,
  Plus,
  Minus,
  ChefHat,
  Receipt,
  StickyNote,
  CheckCircle2,
} from 'lucide-react';
import { db } from '@/lib/db';
import {
  addOrIncrementOrderItem,
  sendKotForOrder,
  updateOrderItemNote,
} from '@/lib/dataLayer';
import { formatRupees } from '@/lib/billing';
import { itemLabel, t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { ItemVariant, MenuItem, OrderItem } from '@/types/domain';
import { Badge, Button, Card, EmptyState, Modal, VegMark } from '@/components/ui/Primitives';

export function OrderPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const language = useAppStore((s) => s.language);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedVariantByItem, setSelectedVariantByItem] = useState<Record<string, string>>({});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && orderId) {
        e.preventDefault();
        navigate(`/pay/${orderId}`);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, orderId]);
  const [sendingKot, setSendingKot] = useState(false);
  const [kotBanner, setKotBanner] = useState<string | null>(null);

  const [noteItem, setNoteItem] = useState<OrderItem | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const order = useLiveQuery(
    () => (orderId ? db.orders.get(orderId) : undefined),
    [orderId]
  );

  const categories =
    useLiveQuery(
      () =>
        restaurantId
          ? db.categories.where('restaurant_id').equals(restaurantId).sortBy('sort_order')
          : [],
      [restaurantId]
    ) ?? [];

  const menuItems =
    useLiveQuery(
      () =>
        restaurantId
          ? db.menu_items.where('restaurant_id').equals(restaurantId).sortBy('sort_order')
          : [],
      [restaurantId]
    ) ?? [];

  const variants =
    useLiveQuery(
      () =>
        restaurantId
          ? db.item_variants.where('restaurant_id').equals(restaurantId).toArray()
          : [],
      [restaurantId]
    ) ?? [];

  const orderItems =
    useLiveQuery(
      () =>
        orderId ? db.order_items.where('order_id').equals(orderId).toArray() : [],
      [orderId]
    ) ?? [];

  const variantsByItem = useMemo(() => {
    const map = new Map<string, ItemVariant[]>();
    for (const v of variants) {
      const list = map.get(v.item_id) ?? [];
      list.push(v);
      map.set(v.item_id, list);
    }
    return map;
  }, [variants]);

  const activeOrderItems = orderItems.filter((oi) => !oi.cancelled);
  const unsentItems = activeOrderItems.filter((oi) => oi.kot_id === null);
  const sentItems = activeOrderItems.filter((oi) => oi.kot_id !== null);

  const unsentQtyByVariant = useMemo(() => {
    const map = new Map<string, OrderItem>();
    for (const oi of unsentItems) {
      map.set(oi.variant_id, oi);
    }
    return map;
  }, [unsentItems]);

  const orderTotalPaise = activeOrderItems.reduce(
    (sum, oi) => sum + oi.qty * oi.price_snapshot_paise,
    0
  );

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCategoryId !== 'ALL' && item.category_id !== selectedCategoryId) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.name_hi.toLowerCase().includes(q)
      );
    });
  }, [menuItems, selectedCategoryId, search]);

  const getActiveVariant = (item: MenuItem): ItemVariant | undefined => {
    const list = variantsByItem.get(item.id) ?? [];
    if (list.length === 0) return undefined;
    const chosenId = selectedVariantByItem[item.id];
    return list.find((v) => v.id === chosenId) ?? list[0];
  };

  const handleDelta = async (item: MenuItem, variant: ItemVariant, deltaQty: number) => {
    if (!restaurantId || !orderId || !item.available) return;
    await addOrIncrementOrderItem({
      restaurantId,
      orderId,
      item,
      variant,
      deltaQty,
    });
  };

  const handleSendKot = async () => {
    if (!orderId || unsentItems.length === 0 || sendingKot) return;
    setSendingKot(true);
    setKotBanner(null);
    try {
      const kot = await sendKotForOrder(orderId);
      if (kot) {
        setKotBanner(
          language === 'hi'
            ? `KOT #${kot.number} किचन को भेज दिया गया!`
            : `KOT #${kot.number} sent to kitchen!`
        );
      }
    } finally {
      setSendingKot(false);
    }
  };

  const openNoteModal = (oi: OrderItem) => {
    setNoteItem(oi);
    setNoteDraft(oi.note);
  };

  const saveNote = async () => {
    if (!noteItem) return;
    await updateOrderItemNote(noteItem.id, noteDraft);
    setNoteItem(null);
  };

  if (!order) {
    return (
      <div className="space-y-4">
        <Button variant="secondary" onClick={() => navigate('/tables')}>
          <ArrowLeft className="w-5 h-5" />
          <span>{t('back', language)}</span>
        </Button>
        <EmptyState
          title={language === 'hi' ? 'ऑर्डर नहीं मिला' : 'Order not found'}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-36 md:pb-28">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="secondary" onClick={() => navigate('/tables')}>
            <ArrowLeft className="w-5 h-5" />
            <span>{t('back', language)}</span>
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-ink truncate">
              {order.table_label}
            </h1>
            <div className="text-sm text-muted">
              {order.type === 'parcel' ? t('parcelOrder', language) : t('navTables', language)}
            </div>
          </div>
        </div>
        <Badge variant={unsentItems.length > 0 ? 'warning' : 'success'}>
          {unsentItems.length} {language === 'hi' ? 'नए' : 'unsent'}
        </Badge>
      </div>

      {kotBanner && (
        <div className="p-3 rounded-xl bg-success-soft border border-success/30 text-success font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{kotBanner}</span>
        </div>
      )}

      {/* Search bar (F2 shortcut on desktop) */}
      <div className="relative">
        <Search className="w-5 h-5 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={searchInputRef}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('search', language)}
          className="w-full min-h-[48px] pl-11 pr-20 rounded-xl border border-border-strong bg-surface text-base focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <span className="hidden md:inline-flex items-center absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border bg-bg px-2 py-0.5 text-[11px] font-bold text-muted">
          F2
        </span>
      </div>

      {/* Category horizontal chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategoryId('ALL')}
          className={[
            'min-h-[48px] px-4 rounded-xl border text-base font-semibold whitespace-nowrap cursor-pointer shrink-0 transition-colors',
            selectedCategoryId === 'ALL'
              ? 'bg-primary text-white border-primary'
              : 'bg-surface text-ink border-border hover:bg-bg',
          ].join(' ')}
        >
          {t('all', language)}
        </button>
        {categories.map((cat) => {
          const active = selectedCategoryId === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategoryId(cat.id)}
              className={[
                'min-h-[48px] px-4 rounded-xl border text-base font-semibold whitespace-nowrap cursor-pointer shrink-0 transition-colors',
                active
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface text-ink border-border hover:bg-bg',
              ].join(' ')}
            >
              {itemLabel(cat, language)}
            </button>
          );
        })}
      </div>

      {/* Menu items grid */}
      {filteredMenu.length === 0 ? (
        <EmptyState title={t('noItemsFound', language)} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredMenu.map((item) => {
            const itemVariants = variantsByItem.get(item.id) ?? [];
            const activeVariant = getActiveVariant(item);
            const unsentRow = activeVariant
              ? unsentQtyByVariant.get(activeVariant.id)
              : undefined;
            const currentQty = unsentRow?.qty ?? 0;

            return (
              <Card
                key={item.id}
                className={[
                  'flex flex-col justify-between gap-3',
                  !item.available ? 'opacity-60 bg-bg' : '',
                ].join(' ')}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <div className="mt-1">
                        <VegMark
                          veg={item.veg}
                          label={item.veg ? t('veg', language) : t('nonVeg', language)}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-base font-bold text-ink leading-snug">
                          {itemLabel(item, language)}
                        </div>
                        {language === 'hi' && item.name_hi && (
                          <div className="text-xs text-muted truncate">{item.name}</div>
                        )}
                      </div>
                    </div>
                    {!item.available && (
                      <Badge variant="danger">{t('soldOut', language)}</Badge>
                    )}
                  </div>

                  {/* Variant pills */}
                  {itemVariants.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {itemVariants.map((v) => {
                        const chosen = v.id === activeVariant?.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              setSelectedVariantByItem((prev) => ({
                                ...prev,
                                [item.id]: v.id,
                              }))
                            }
                            className={[
                              'min-h-[40px] px-3 rounded-lg border text-sm font-semibold cursor-pointer tabular-nums transition-colors',
                              chosen
                                ? 'bg-primary-soft border-primary text-primary'
                                : 'bg-bg border-border text-ink hover:border-border-strong',
                            ].join(' ')}
                          >
                            {v.label} · {formatRupees(v.price_paise)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Add / Qty controls */}
                {activeVariant && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                    <div className="text-lg font-bold text-ink tabular-nums">
                      {formatRupees(activeVariant.price_paise)}
                    </div>

                    {!item.available ? (
                      <span className="text-sm font-semibold text-danger">
                        {t('soldOut', language)}
                      </span>
                    ) : currentQty === 0 ? (
                      <Button
                        variant="primary"
                        onClick={() => handleDelta(item, activeVariant, 1)}
                      >
                        <Plus className="w-5 h-5" />
                        <span>{t('add', language)}</span>
                      </Button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {unsentRow && (
                          <button
                            type="button"
                            onClick={() => openNoteModal(unsentRow)}
                            className="inline-flex items-center gap-1 min-h-[48px] px-2.5 rounded-xl border border-border bg-surface text-xs font-semibold text-muted hover:text-ink hover:bg-bg cursor-pointer"
                            title={t('addNote', language)}
                          >
                            <StickyNote className="w-4 h-4" />
                            <span>{language === 'hi' ? 'नोट' : 'Note'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelta(item, activeVariant, -1)}
                          className="min-h-[48px] min-w-[48px] rounded-xl border border-border-strong bg-surface text-ink flex items-center justify-center hover:bg-bg cursor-pointer"
                        >
                          <Minus className="w-5 h-5" />
                        </button>
                        <span className="min-w-[28px] text-center text-lg font-bold tabular-nums text-primary">
                          {currentQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDelta(item, activeVariant, 1)}
                          className="min-h-[48px] min-w-[48px] rounded-xl border border-primary bg-primary text-white flex items-center justify-center hover:bg-primary-hover cursor-pointer"
                        >
                          <Plus className="w-5 h-5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Order Summary: Unsent vs Already Sent */}
      {activeOrderItems.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {unsentItems.length > 0 && (
            <Card className="border-warning/40 bg-warning-soft/40">
              <h2 className="text-base font-bold text-warning mb-2">
                {t('unsentItems', language)} ({unsentItems.length})
              </h2>
              <div className="space-y-2">
                {unsentItems.map((oi) => (
                  <div
                    key={oi.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-surface border border-border"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-ink truncate">
                        {itemLabel(
                          { name: oi.name_snapshot, name_hi: oi.name_hi_snapshot },
                          language
                        )}{' '}
                        ({oi.variant_label}) × {oi.qty}
                      </div>
                      {oi.note && (
                        <div className="text-xs text-warning font-semibold mt-0.5">
                          Note: {oi.note}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openNoteModal(oi)}
                        className="min-h-[40px] px-2.5 rounded-lg border border-border text-xs font-semibold text-muted hover:text-ink cursor-pointer inline-flex items-center gap-1"
                      >
                        <StickyNote className="w-3.5 h-3.5" />
                        <span>{language === 'hi' ? 'नोट' : 'Note'}</span>
                      </button>
                      <span className="font-bold tabular-nums text-ink">
                        {formatRupees(oi.qty * oi.price_snapshot_paise)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {sentItems.length > 0 && (
            <Card className="border-success/30 bg-success-soft/30">
              <h2 className="text-base font-bold text-success mb-2">
                {t('alreadySent', language)} ({sentItems.length})
              </h2>
              <div className="space-y-2">
                {sentItems.map((oi) => (
                  <div
                    key={oi.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-surface border border-border"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-ink truncate">
                        {itemLabel(
                          { name: oi.name_snapshot, name_hi: oi.name_hi_snapshot },
                          language
                        )}{' '}
                        ({oi.variant_label}) × {oi.qty}
                      </div>
                      {oi.note && (
                        <div className="text-xs text-muted mt-0.5">Note: {oi.note}</div>
                      )}
                    </div>
                    <span className="font-bold tabular-nums text-ink shrink-0">
                      {formatRupees(oi.qty * oi.price_snapshot_paise)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Sticky Bottom Action Bar */}
      <div className="fixed bottom-[64px] md:bottom-0 left-0 md:left-60 right-0 z-20 bg-surface border-t border-border p-3">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center justify-between sm:block">
            <div className="text-xs font-semibold text-muted">
              {activeOrderItems.reduce((s, oi) => s + oi.qty, 0)} {t('itemsInCart', language)}
            </div>
            <div className="text-2xl font-bold text-ink tabular-nums">
              {formatRupees(orderTotalPaise)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:w-auto">
            <Button
              variant="secondary"
              size="lg"
              disabled={unsentItems.length === 0 || sendingKot}
              onClick={handleSendKot}
            >
              <ChefHat className="w-5 h-5" />
              <span>
                {t('sendKot', language)}
                {unsentItems.length > 0 ? ` (${unsentItems.length})` : ''}
              </span>
            </Button>
            <Button
              variant="primary"
              size="lg"
              disabled={activeOrderItems.length === 0}
              onClick={() => navigate(`/pay/${order.id}`)}
            >
              <Receipt className="w-5 h-5" />
              <span>{t('makeBill', language)}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Note Modal */}
      <Modal
        open={Boolean(noteItem)}
        onClose={() => setNoteItem(null)}
        title={t('addNote', language)}
        closeLabel={t('close', language)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setNoteItem(null)}>
              {t('cancel', language)}
            </Button>
            <Button variant="primary" onClick={saveNote}>
              {t('save', language)}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {noteItem && (
            <div className="font-semibold text-ink">
              {itemLabel(
                { name: noteItem.name_snapshot, name_hi: noteItem.name_hi_snapshot },
                language
              )}{' '}
              ({noteItem.variant_label})
            </div>
          )}
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={language === 'hi' ? 'कम तीखा, बिना प्याज़...' : 'Less spicy, no onion...'}
            className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
          />
          <div className="flex flex-wrap gap-2">
            {['Less spicy', 'No onion', 'Extra butter', 'Jain'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setNoteDraft(preset)}
                className="min-h-[40px] px-3 rounded-lg border border-border bg-bg text-sm font-semibold text-ink hover:border-primary cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
