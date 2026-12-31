import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  PlusCircle,
  ShoppingBag,
  LayoutGrid,
  ChefHat,
  Receipt,
  BookOpen,
  Wallet,
  Package,
  BarChart3,
  Printer,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { db } from '@/lib/db';
import { createParcelOrder, flushSyncQueue } from '@/lib/dataLayer';
import { formatRupees } from '@/lib/billing';
import { getTodayKey } from '@/lib/billNumber';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Bill } from '@/types/domain';
import { Badge, Button, Card, EmptyState } from '@/components/ui/Primitives';
import { PrintReceiptModal } from '@/components/PrintReceiptModal';

export function HomePage() {
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const language = useAppStore((s) => s.language);

  const [creatingParcel, setCreatingParcel] = useState(false);
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  const todayKey = getTodayKey();

  const restaurant = useLiveQuery(
    () => (restaurantId ? db.restaurants.get(restaurantId) : undefined),
    [restaurantId]
  );

  const lowStockItems =
    useLiveQuery(
      () =>
        restaurantId
          ? db.stock_items
              .where('restaurant_id')
              .equals(restaurantId)
              .filter((s) => s.qty <= s.low_limit)
              .toArray()
          : [],
      [restaurantId]
    ) ?? [];

  const pendingSyncCount =
    useLiveQuery(
      () =>
        restaurantId
          ? db.sync_queue
              .where('restaurant_id')
              .equals(restaurantId)
              .filter((q) => q.status === 'pending' || q.status === 'failed')
              .count()
          : 0,
      [restaurantId]
    ) ?? 0;

  const [syncing, setSyncing] = useState(false);

  const handleSyncNow = async () => {
    if (!restaurantId || syncing) return;
    setSyncing(true);
    try {
      await flushSyncQueue(restaurantId);
    } finally {
      setSyncing(false);
    }
  };

  const bills =
    useLiveQuery(
      () =>
        restaurantId
          ? db.bills.where('restaurant_id').equals(restaurantId).reverse().sortBy('created_at')
          : [],
      [restaurantId]
    ) ?? [];

  const tables =
    useLiveQuery(
      () => (restaurantId ? db.dining_tables.where('restaurant_id').equals(restaurantId).toArray() : []),
      [restaurantId]
    ) ?? [];

  const pendingKotsCount =
    useLiveQuery(
      () =>
        restaurantId
          ? db.kots
              .where('restaurant_id')
              .equals(restaurantId)
              .filter((k) => k.status === 'new' || k.status === 'cooking')
              .count()
          : 0,
      [restaurantId]
    ) ?? 0;

  const todayBills = bills.filter(
    (b) => b.created_at.slice(0, 10) === todayKey && b.status === 'final'
  );
  const todaySalesPaise = todayBills.reduce((sum, b) => sum + b.total_paise, 0);
  const openTablesCount = tables.filter((tb) => tb.status !== 'free').length;
  const recentBills = [...bills].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);

  const handleNewParcel = async () => {
    if (!restaurantId || creatingParcel) return;
    setCreatingParcel(true);
    try {
      const order = await createParcelOrder({
        restaurantId,
        createdBy: currentUser?.name ?? 'Staff',
      });
      navigate(`/order/${order.id}`);
    } finally {
      setCreatingParcel(false);
    }
  };

  const quickLinks = [
    { label: t('navTables', language), to: '/tables', icon: LayoutGrid },
    { label: t('navKitchen', language), to: '/kitchen', icon: ChefHat },
    { label: t('navBills', language), to: '/bills', icon: Receipt },
    { label: t('khata', language), to: '/khata', icon: BookOpen },
    { label: t('expenses', language), to: '/expenses', icon: Wallet },
    { label: t('stock', language), to: '/stock', icon: Package },
    { label: t('navReports', language), to: '/reports', icon: BarChart3 },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting & Title */}
      <div>
        <h1 className="text-2xl font-bold text-ink">
          {restaurant?.name ?? t('appName', language)}
        </h1>
        <p className="text-base text-muted mt-0.5">
          {language === 'hi' ? 'नमस्ते' : 'Welcome'}, {currentUser?.name ?? ''}
        </p>
      </div>

      {/* Operational Alert Banners (Low Stock & Unsynced Queue) */}
      {(lowStockItems.length > 0 || pendingSyncCount > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {lowStockItems.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('/more?tab=stock')}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-3.5 text-left cursor-pointer hover:border-[#B91C1C]/60 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-5 h-5 text-[#B91C1C] shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#B91C1C]">
                    {language === 'hi'
                      ? `${lowStockItems.length} स्टॉक आइटम कम हैं`
                      : `${lowStockItems.length} low-stock alert${lowStockItems.length > 1 ? 's' : ''}`}
                  </div>
                  <div className="text-xs text-[#57534E] truncate">
                    {lowStockItems.map((i) => i.name).join(', ')}
                  </div>
                </div>
              </div>
              <span className="text-xs font-bold text-[#B91C1C] shrink-0">
                {language === 'hi' ? 'देखें →' : 'View →'}
              </span>
            </button>
          )}

          {pendingSyncCount > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#B45309]/30 bg-[#FFFBEB] p-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <RefreshCw className={`w-5 h-5 text-[#B45309] shrink-0 ${syncing ? 'animate-spin' : ''}`} />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#B45309]">
                    {language === 'hi'
                      ? `${pendingSyncCount} रिकॉर्ड सिंक बाकी`
                      : `${pendingSyncCount} record${pendingSyncCount > 1 ? 's' : ''} pending sync`}
                  </div>
                  <div className="text-xs text-[#57534E]">
                    {language === 'hi' ? 'लोकल में सुरक्षित हैं' : 'Safely saved offline on device'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncNow()}
                className="min-h-[40px] rounded-lg border border-[#B45309]/40 bg-white px-3 text-xs font-bold text-[#B45309] cursor-pointer disabled:opacity-50 shrink-0"
              >
                {t('syncNow', language)}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <div className="text-sm font-semibold text-muted">{t('todaySales', language)}</div>
          <div className="text-2xl sm:text-3xl font-bold text-primary tabular-nums mt-1">
            {formatRupees(todaySalesPaise)}
          </div>
        </Card>
        <Card>
          <div className="text-sm font-semibold text-muted">{t('openTables', language)}</div>
          <div className="text-2xl sm:text-3xl font-bold text-ink tabular-nums mt-1">
            {openTablesCount}
          </div>
        </Card>
        <Card>
          <div className="text-sm font-semibold text-muted">{t('pendingKots', language)}</div>
          <div className="text-2xl sm:text-3xl font-bold text-warning tabular-nums mt-1">
            {pendingKotsCount}
          </div>
        </Card>
        <Card>
          <div className="text-sm font-semibold text-muted">{t('billsToday', language)}</div>
          <div className="text-2xl sm:text-3xl font-bold text-success tabular-nums mt-1">
            {todayBills.length}
          </div>
        </Card>
      </div>

      {/* Two Big Primary Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Button variant="primary" size="lg" fullWidth onClick={() => navigate('/tables')}>
          <PlusCircle className="w-6 h-6" />
          <span>{t('newOrder', language)}</span>
        </Button>
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          onClick={handleNewParcel}
          disabled={creatingParcel}
        >
          <ShoppingBag className="w-6 h-6 text-primary" />
          <span>{t('newParcel', language)}</span>
        </Button>
      </div>

      {/* Quick Links */}
      <section>
        <h2 className="text-lg font-bold text-ink mb-3">{t('quickActions', language)}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {quickLinks.map((ql) => {
            const Icon = ql.icon;
            return (
              <button
                key={ql.to}
                type="button"
                onClick={() => navigate(ql.to)}
                className="flex items-center gap-2.5 min-h-[56px] px-3 py-3 rounded-xl bg-surface border border-border text-left text-sm sm:text-base font-semibold text-ink hover:border-primary/40 hover:bg-primary-soft/50 cursor-pointer transition-colors"
              >
                <Icon className="w-5 h-5 text-primary shrink-0" />
                <span className="leading-tight">{ql.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Bills */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-ink">{t('recentBills', language)}</h2>
          <Button variant="ghost" onClick={() => navigate('/bills')}>
            <span>{t('all', language)}</span>
          </Button>
        </div>

        {recentBills.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-10 h-10" />}
            title={language === 'hi' ? 'अभी कोई बिल नहीं है' : 'No bills yet'}
            description={
              language === 'hi'
                ? 'नया ऑर्डर या पार्सल शुरू करें और बिल बनाएं।'
                : 'Start a new order or parcel to create your first bill.'
            }
          />
        ) : (
          <div className="space-y-2">
            {recentBills.map((bill) => (
              <button
                key={bill.id}
                type="button"
                onClick={() => setSelectedBill(bill)}
                className="w-full text-left p-4 rounded-xl bg-surface border border-border hover:border-primary/40 transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-ink tabular-nums">{bill.bill_no}</span>
                    <Badge variant={bill.status === 'final' ? 'success' : 'danger'}>
                      {bill.status === 'final'
                        ? t('billFinal', language)
                        : t('billCancelled', language)}
                    </Badge>
                  </div>
                  <div className="text-sm text-muted mt-0.5 truncate">
                    {bill.table_label} ·{' '}
                    {new Date(bill.created_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-lg font-bold text-ink tabular-nums">
                    {formatRupees(bill.total_paise)}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                    <Printer className="w-4 h-4" />
                    <span className="hidden sm:inline">{language === 'hi' ? 'प्रिंट' : 'Print'}</span>
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <PrintReceiptModal
        open={Boolean(selectedBill)}
        onClose={() => setSelectedBill(null)}
        bill={selectedBill}
        restaurant={restaurant}
      />
    </div>
  );
}
