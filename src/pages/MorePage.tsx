import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  CreditCard,
  Crown,
  Minus,
  Package,
  Plus,
  Receipt,
  Settings,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db } from '@/lib/db';
import {
  addCustomer,
  addExpense,
  addStockItem,
  createStaff,
  fetchServerEntitlement,
  getCloudSession,
  listSaasPayments,
  moveStock,
  PLANS,
  formatUserFacingError,
  recordKhataEntry,
  restoreFromCloud,
  setOwnerPin,
  signInCloudOwner,
  signOutCloudOwner,
  startDodoCheckout,
  submitManualUpiPayment,
  updateRestaurant,
  updateRestaurantUpiSettings,
} from '@/lib/dataLayer';
import {
  isValidUtr,
  mapUtrSubmissionError,
  normalizeUtr,
  type SaasPaymentRecord,
} from '@/lib/manualUpi';
import type { Entitlement } from '@/lib/entitlement';
import { QRCodeSVG } from 'qrcode.react';
import {
  localUpiQrProvider,
  validatePayeeName,
  validateUpiId,
} from '@/lib/paymentProvider';
import { formatRupees, parseRupeesToPaise } from '@/lib/billing';
import { APP_CONFIG, resolveSubscriptionPayee } from '@/lib/appConfig';
import { buildSupportWhatsAppUrl } from '@/lib/contact';
import { getTodayKey } from '@/lib/billNumber';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Customer, GstMode, PlanId, Role } from '@/types/domain';

type MoreTab = 'khata' | 'expenses' | 'stock' | 'settings' | 'subscription';

const EXPENSE_CATEGORIES = [
  'Sabzi/Mandi',
  'Dairy',
  'Gas',
  'Staff',
  'Bijli',
  'Other',
];

const GST_RATES = [
  { label: '0%', bps: 0 },
  { label: '5%', bps: 500 },
  { label: '12%', bps: 1200 },
  { label: '18%', bps: 1800 },
];

export function MorePage() {
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const lang = useAppStore((s) => s.language);
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = (searchParams.get('tab') as MoreTab | null) ?? 'khata';
  const [activeTab, setActiveTab] = useState<MoreTab>(
    ['khata', 'expenses', 'stock', 'settings', 'subscription'].includes(initialTab)
      ? initialTab
      : 'khata'
  );

  const selectTab = (tab: MoreTab) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  const tabs: { id: MoreTab; label: string; Icon: typeof BookOpen }[] = [
    { id: 'khata', label: t('khata', lang), Icon: BookOpen },
    { id: 'expenses', label: t('expenses', lang), Icon: Receipt },
    { id: 'stock', label: t('stock', lang), Icon: Package },
    { id: 'settings', label: t('settings', lang), Icon: Settings },
    { id: 'subscription', label: t('subscription', lang), Icon: Crown },
  ];

  return (
    <div className="space-y-4 pb-8">
      <h1 className="text-xl font-bold text-[#1C1917]">{t('navMore', lang)}</h1>

      {/* Tab Selector */}
      <div className="flex flex-wrap gap-2 pb-1">
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => selectTab(id)}
              className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors cursor-pointer ${
                active
                  ? 'border-[#C2410C] bg-[#C2410C] text-white'
                  : 'border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#FAFAF9]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {restaurantId && activeTab === 'khata' && (
        <KhataSection restaurantId={restaurantId} lang={lang} />
      )}
      {restaurantId && activeTab === 'expenses' && (
        <ExpensesSection
          restaurantId={restaurantId}
          lang={lang}
          userName={currentUser?.name ?? 'Staff'}
        />
      )}
      {restaurantId && activeTab === 'stock' && (
        <StockSection restaurantId={restaurantId} lang={lang} />
      )}
      {restaurantId && activeTab === 'settings' && (
        <SettingsSection
          restaurantId={restaurantId}
          lang={lang}
          isOwner={currentUser?.role === 'owner'}
          userId={currentUser?.id ?? ''}
          userName={currentUser?.name ?? 'Owner'}
          userRole={currentUser?.role ?? 'waiter'}
        />
      )}
      {restaurantId && activeTab === 'subscription' && (
        <SubscriptionSection restaurantId={restaurantId} lang={lang} />
      )}
    </div>
  );
}

// ── Khata (Customer Udhaar) ────────────────────────────────────────────────────

function KhataSection({ restaurantId, lang }: { restaurantId: string; lang: 'hi' | 'en' }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [entryAmount, setEntryAmount] = useState('');
  const [entryNote, setEntryNote] = useState('');

  const customers = useLiveQuery(
    async () => {
      const rows = await db.customers.where('restaurant_id').equals(restaurantId).toArray();
      return rows.sort((a, b) => b.balance_paise - a.balance_paise);
    },
    [restaurantId],
    []
  );

  const selectedCustomer: Customer | undefined = useMemo(
    () => (customers ?? []).find((c) => c.id === selectedCustomerId),
    [customers, selectedCustomerId]
  );

  const ledgerEntries = useLiveQuery(
    async () => {
      if (!selectedCustomerId) return [];
      const rows = await db.khata_entries
        .where('customer_id')
        .equals(selectedCustomerId)
        .toArray();
      return rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
    [selectedCustomerId],
    []
  );

  const totalUdhaarPaise = useMemo(
    () => (customers ?? []).reduce((s, c) => s + Math.max(0, c.balance_paise), 0),
    [customers]
  );

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await addCustomer({ restaurantId, name, phone });
    setName('');
    setPhone('');
  };

  const handleRecordEntry = async (type: 'debit' | 'credit') => {
    if (!selectedCustomerId || !entryAmount.trim()) return;
    const paise = parseRupeesToPaise(entryAmount);
    if (paise <= 0) return;
    await recordKhataEntry({
      restaurantId,
      customerId: selectedCustomerId,
      type,
      amountPaise: paise,
      note: entryNote || (type === 'credit' ? 'Paisa Mila' : 'Udhaar Diya'),
    });
    setEntryAmount('');
    setEntryNote('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E7E5E4] bg-white p-4 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-[#57534E]">
          {lang === 'hi' ? 'कुल बाकी उधार' : 'Total Pending Udhaar'}
        </span>
        <span className="text-2xl font-bold text-[#B45309] tabular-nums">
          {formatRupees(totalUdhaarPaise)}
        </span>
      </div>

      {/* Add Customer Form */}
      <form
        onSubmit={(e) => void handleAddCustomer(e)}
        className="flex flex-wrap items-end gap-2 rounded-xl border border-[#E7E5E4] bg-white p-4"
      >
        <div className="min-w-[160px] flex-1">
          <label className="mb-1 block text-xs font-semibold text-[#57534E]">
            {lang === 'hi' ? 'ग्राहक का नाम' : 'Customer Name'}
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={lang === 'hi' ? 'जैसे रमेश शर्मा' : 'e.g. Ramesh Sharma'}
            className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
          />
        </div>
        <div className="min-w-[140px] flex-1">
          <label className="mb-1 block text-xs font-semibold text-[#57534E]">
            {lang === 'hi' ? 'मोबाइल नंबर' : 'Phone'}
          </label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="98XXXXXXXX"
            className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 text-sm font-bold text-white"
        >
          <UserPlus className="h-5 w-5" />
          <span>{lang === 'hi' ? 'ग्राहक जोड़ें' : 'Add Customer'}</span>
        </button>
      </form>

      {/* Customers List */}
      <div className="space-y-2">
        {(customers ?? []).length === 0 ? (
          <div className="rounded-xl border border-[#E7E5E4] bg-white p-8 text-center text-sm text-[#57534E]">
            {lang === 'hi' ? 'अभी कोई ग्राहक नहीं है' : 'No khata customers yet'}
          </div>
        ) : (
          (customers ?? []).map((cust) => (
            <button
              key={cust.id}
              type="button"
              onClick={() => setSelectedCustomerId(cust.id)}
              className={`flex min-h-[64px] w-full items-center justify-between rounded-xl border bg-white p-4 text-left ${
                selectedCustomerId === cust.id ? 'border-[#C2410C]' : 'border-[#E7E5E4]'
              }`}
            >
              <div>
                <div className="text-base font-bold text-[#1C1917]">{cust.name}</div>
                {cust.phone && <div className="text-xs text-[#57534E]">{cust.phone}</div>}
              </div>
              <div className="text-right">
                <div
                  className={`text-lg font-bold tabular-nums ${
                    cust.balance_paise > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  }`}
                >
                  {formatRupees(cust.balance_paise)}
                </div>
                <div className="text-xs text-[#57534E]">
                  {cust.balance_paise > 0
                    ? lang === 'hi'
                      ? 'बाकी है'
                      : 'Due'
                    : lang === 'hi'
                      ? 'साफ'
                      : 'Settled'}
                </div>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Selected Customer Ledger Drawer/Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
          <div className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#E7E5E4] bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
              <div>
                <h2 className="text-lg font-bold text-[#1C1917]">{selectedCustomer.name}</h2>
                <p className="text-xs font-semibold text-[#57534E] tabular-nums">
                  {lang === 'hi' ? 'बाकी: ' : 'Balance: '}
                  {formatRupees(selectedCustomer.balance_paise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#E7E5E4] px-3 text-sm font-semibold"
              >
                <X className="h-4 w-4" />
                <span>{t('close', lang)}</span>
              </button>
            </div>

            <div className="space-y-3 border-b border-[#E7E5E4] bg-[#FAFAF9] p-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={entryAmount}
                  onChange={(e) => setEntryAmount(e.target.value)}
                  placeholder="₹ Amount"
                  className="min-h-[48px] rounded-xl border border-[#E7E5E4] bg-white px-3 text-base font-bold tabular-nums focus:border-[#C2410C] focus:outline-none"
                />
                <input
                  type="text"
                  value={entryNote}
                  onChange={(e) => setEntryNote(e.target.value)}
                  placeholder={lang === 'hi' ? 'नोट (वैकल्पिक)' : 'Note (optional)'}
                  className="min-h-[48px] rounded-xl border border-[#E7E5E4] bg-white px-3 text-base focus:border-[#C2410C] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleRecordEntry('credit')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-[#15803D] px-3 text-sm font-bold text-white"
                >
                  <ArrowDownLeft className="h-5 w-5" />
                  <span>{lang === 'hi' ? 'पैसा मिला' : 'Paisa Mila'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRecordEntry('debit')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-3 text-sm font-bold text-white"
                >
                  <ArrowUpRight className="h-5 w-5" />
                  <span>{lang === 'hi' ? 'उधार दिया' : 'Udhaar Diya'}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {(ledgerEntries ?? []).length === 0 ? (
                <p className="py-6 text-center text-sm text-[#57534E]">
                  {lang === 'hi' ? 'कोई एंट्री नहीं' : 'No ledger entries yet'}
                </p>
              ) : (
                (ledgerEntries ?? []).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between rounded-lg border border-[#E7E5E4] px-3 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-semibold text-[#1C1917]">{entry.note}</div>
                      <div className="text-xs text-[#57534E]">
                        {new Date(entry.created_at).toLocaleString('en-IN')}
                      </div>
                    </div>
                    <span
                      className={`font-bold tabular-nums ${
                        entry.type === 'credit' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {entry.type === 'credit' ? '-' : '+'}
                      {formatRupees(entry.amount_paise)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Expenses ───────────────────────────────────────────────────────────────────

function ExpensesSection({
  restaurantId,
  lang,
  userName,
}: {
  restaurantId: string;
  lang: 'hi' | 'en';
  userName: string;
}) {
  const todayKey = getTodayKey();
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');

  const expenses = useLiveQuery(
    async () => {
      const rows = await db.expenses.where('restaurant_id').equals(restaurantId).toArray();
      return rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
    [restaurantId],
    []
  );

  const todayTotalPaise = useMemo(
    () =>
      (expenses ?? [])
        .filter((e) => e.date === todayKey)
        .reduce((s, e) => s + e.amount_paise, 0),
    [expenses, todayKey]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const paise = parseRupeesToPaise(amountStr);
    if (paise <= 0) return;
    await addExpense({
      restaurantId,
      category,
      amountPaise: paise,
      note,
      date: todayKey,
      createdBy: userName,
    });
    setAmountStr('');
    setNote('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E5E4] bg-white p-4">
        <span className="text-sm font-semibold text-[#57534E]">
          {lang === 'hi' ? 'आज का कुल खर्चा' : "Today's Total Expenses"}
        </span>
        <span className="text-2xl font-bold text-[#B91C1C] tabular-nums">
          {formatRupees(todayTotalPaise)}
        </span>
      </div>

      <form
        onSubmit={(e) => void handleAdd(e)}
        className="space-y-3 rounded-xl border border-[#E7E5E4] bg-white p-4"
      >
        <div className="flex flex-wrap gap-2">
          {EXPENSE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`min-h-[42px] rounded-xl border px-3 text-sm font-semibold ${
                category === cat
                  ? 'border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]'
                  : 'border-[#E7E5E4] bg-white text-[#1C1917]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="number"
            min="1"
            step="1"
            required
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            placeholder="₹ Amount"
            className="min-h-[48px] w-36 rounded-xl border border-[#E7E5E4] px-3 text-base font-bold tabular-nums focus:border-[#C2410C] focus:outline-none"
          />
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={lang === 'hi' ? 'विवरण (जैसे 5 kg टमाटर)' : 'Note (e.g. 5 kg tomatoes)'}
            className="min-h-[48px] flex-1 rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 text-sm font-bold text-white"
          >
            <Plus className="h-5 w-5" />
            <span>{t('add', lang)}</span>
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {(expenses ?? []).length === 0 ? (
          <div className="rounded-xl border border-[#E7E5E4] bg-white p-8 text-center text-sm text-[#57534E]">
            {lang === 'hi' ? 'कोई खर्चा दर्ज नहीं है' : 'No expenses recorded yet'}
          </div>
        ) : (
          (expenses ?? []).map((exp) => (
            <div
              key={exp.id}
              className="flex items-center justify-between rounded-xl border border-[#E7E5E4] bg-white px-4 py-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[#FAFAF9] border border-[#E7E5E4] px-2 py-0.5 text-xs font-bold text-[#1C1917]">
                    {exp.category}
                  </span>
                  <span className="text-xs text-[#57534E] tabular-nums">{exp.date}</span>
                </div>
                {exp.note && <div className="mt-1 text-sm text-[#1C1917]">{exp.note}</div>}
              </div>
              <div className="text-lg font-bold text-[#B91C1C] tabular-nums">
                {formatRupees(exp.amount_paise)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ── Stock ──────────────────────────────────────────────────────────────────────

function StockSection({ restaurantId, lang }: { restaurantId: string; lang: 'hi' | 'en' }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [qty, setQty] = useState('');
  const [lowLimit, setLowLimit] = useState('5');

  const stockItems = useLiveQuery(
    async () => db.stock_items.where('restaurant_id').equals(restaurantId).sortBy('name'),
    [restaurantId],
    []
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await addStockItem({
      restaurantId,
      name,
      unit,
      qty: Number(qty) || 0,
      lowLimit: Number(lowLimit) || 0,
    });
    setName('');
    setQty('');
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="grid grid-cols-2 gap-2 rounded-xl border border-[#E7E5E4] bg-white p-4 sm:grid-cols-5"
      >
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={lang === 'hi' ? 'सामान (जैसे पनीर)' : 'Item (e.g. Paneer)'}
          className="col-span-2 min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none sm:col-span-2"
        />
        <input
          type="text"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          placeholder="kg / L / pcs"
          className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
        />
        <input
          type="number"
          min="0"
          step="0.5"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          placeholder={lang === 'hi' ? 'मात्रा' : 'Qty'}
          className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-base tabular-nums focus:border-[#C2410C] focus:outline-none"
        />
        <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
          <div className="flex flex-col sm:hidden">
            <label className="text-[11px] font-semibold text-[#57534E] leading-tight mb-0.5">
              {lang === 'hi' ? 'कम अलर्ट' : 'Min alert'}
            </label>
            <input
              type="number"
              min="0"
              value={lowLimit}
              onChange={(e) => setLowLimit(e.target.value)}
              aria-label={lang === 'hi' ? 'कम स्टॉक अलर्ट लिमिट' : 'Low stock alert limit'}
              placeholder="Min"
              className="min-h-[48px] w-20 rounded-xl border border-[#E7E5E4] px-2 text-sm tabular-nums focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1 rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white"
          >
            <Plus className="h-5 w-5" />
            <span>{t('add', lang)}</span>
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {(stockItems ?? []).length === 0 ? (
          <div className="rounded-xl border border-[#E7E5E4] bg-white p-8 text-center text-sm text-[#57534E]">
            {lang === 'hi' ? 'अभी कोई स्टॉक आइटम नहीं' : 'No stock items added yet'}
          </div>
        ) : (
          (stockItems ?? []).map((item) => {
            const isLow = item.qty <= item.low_limit;
            return (
              <div
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 ${
                  isLow ? 'border-[#B91C1C]/40' : 'border-[#E7E5E4]'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-[#1C1917]">{item.name}</span>
                    {isLow && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#B91C1C]/30 bg-[#FEF2F2] px-2 py-0.5 text-xs font-bold text-[#B91C1C]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>{lang === 'hi' ? 'कम स्टॉक' : 'LOW STOCK'}</span>
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-[#57534E] tabular-nums">
                    {item.qty} {item.unit} (Min: {item.low_limit})
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void moveStock({
                        restaurantId,
                        stockItemId: item.id,
                        type: 'out',
                        qty: 1,
                        note: 'Quick out',
                      })
                    }
                    className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3.5 text-sm font-bold text-[#B91C1C]"
                  >
                    <Minus className="h-4 w-4" />
                    <span>Out</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void moveStock({
                        restaurantId,
                        stockItemId: item.id,
                        type: 'in',
                        qty: 1,
                        note: 'Quick in',
                      })
                    }
                    className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-3.5 text-sm font-bold text-[#15803D]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>In</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Settings & Staff ───────────────────────────────────────────────────────────

function SettingsSection({
  restaurantId,
  lang,
  isOwner,
  userId,
  userName,
  userRole,
}: {
  restaurantId: string;
  lang: 'hi' | 'en';
  isOwner: boolean;
  userId: string;
  userName: string;
  userRole: Role;
}) {
  const restaurant = useLiveQuery(() => db.restaurants.get(restaurantId), [restaurantId]);
  const staff = useLiveQuery(
    () => db.users.where('restaurant_id').equals(restaurantId).toArray(),
    [restaurantId],
    []
  );

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [gstMode, setGstMode] = useState<GstMode>('off');
  const [gstRateBps, setGstRateBps] = useState(500);
  const [upiId, setUpiId] = useState('');
  const [upiPayeeName, setUpiPayeeName] = useState('');
  const [upiError, setUpiError] = useState<string | null>(null);
  const [deviceSeries, setDeviceSeries] = useState('A');
  const [maxDiscountPct, setMaxDiscountPct] = useState('10');
  const [savedMsg, setSavedMsg] = useState(false);

  // Add Staff form
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<Role>('cashier');
  const [staffPin, setStaffPin] = useState('');

  // Cloud Sync (Supabase Auth) state
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudSessionEmail, setCloudSessionEmail] = useState<string | null>(null);
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string | null>(null);
  const [restoringCloud, setRestoringCloud] = useState(false);
  const [resetPinInput, setResetPinInput] = useState('');
  const [resetPinMsg, setResetPinMsg] = useState<string | null>(null);
  const currentUser = useAppStore((s) => s.currentUser);

  const handleResetOwnerPin = async () => {
    if (!restaurantId || !currentUser) return;
    setResetPinMsg(null);
    const res = await setOwnerPin({
      restaurantId,
      userId: currentUser.id,
      newPin: resetPinInput,
    });
    if (!res.ok) {
      setResetPinMsg(formatUserFacingError(res.code || res.error, lang));
      return;
    }
    setResetPinInput('');
    setResetPinMsg(
      lang === 'hi'
        ? 'आपका Owner PIN अपडेट हो गया है।'
        : 'Your Owner PIN has been updated.'
    );
  };

  const handleRestoreFromCloud = async () => {
    if (!restaurantId || restoringCloud) return;
    setRestoringCloud(true);
    setCloudStatusMsg(null);
    try {
      const res = await restoreFromCloud(restaurantId);
      if (!res.ok) {
        setCloudStatusMsg(res.error);
      } else {
        setCloudStatusMsg(
          lang === 'hi'
            ? `क्लाउड से ${res.restoredCount} रिकॉर्ड रीस्टोर हो गए।`
            : `Restored ${res.restoredCount} records from cloud.`
        );
      }
    } finally {
      setRestoringCloud(false);
    }
  };

  useEffect(() => {
    getCloudSession().then((sess) => {
      if (sess?.email) setCloudSessionEmail(sess.email);
    });
  }, []);

  const handleCloudSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudStatusMsg(null);
    const res = await signInCloudOwner(cloudEmail, cloudPassword);
    if (res.ok) {
      setCloudSessionEmail(res.email);
      setCloudPassword('');
      setCloudStatusMsg(lang === 'hi' ? 'क्लाउड सिंक चालू हो गया' : 'Cloud sync connected');
    } else {
      setCloudStatusMsg(res.error);
    }
  };

  const handleCloudSignOut = async () => {
    await signOutCloudOwner();
    setCloudSessionEmail(null);
    setCloudStatusMsg(lang === 'hi' ? 'क्लाउड से लॉगआउट हो गया' : 'Signed out of cloud sync');
  };

  useEffect(() => {
    if (!restaurant) return;
    setName(restaurant.name);
    setAddress(restaurant.address);
    setPhone(restaurant.phone);
    setGstin(restaurant.gstin);
    setGstMode(restaurant.gst_mode);
    setGstRateBps(restaurant.gst_rate_bps);
    setUpiId(restaurant.upi_id);
    setUpiPayeeName(restaurant.upi_payee_name || restaurant.name);
    setDeviceSeries(restaurant.device_series);
    setMaxDiscountPct(String(restaurant.cashier_max_discount_pct));
  }, [restaurant]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpiError(null);

    const upiChanged =
      upiId.trim() !== (restaurant?.upi_id ?? '') ||
      upiPayeeName.trim() !== (restaurant?.upi_payee_name || restaurant?.name || '');

    if (isOwner && upiChanged) {
      const upiCheck = validateUpiId(upiId);
      if (!upiCheck.valid) {
        setUpiError(upiCheck.error ?? 'Invalid UPI ID');
        return;
      }
      const nameCheck = validatePayeeName(upiPayeeName);
      if (!nameCheck.valid) {
        setUpiError(nameCheck.error ?? 'Invalid Payee Name');
        return;
      }
      await updateRestaurantUpiSettings({
        restaurantId,
        upiId: upiId.trim(),
        payeeName: upiPayeeName.trim(),
        userId,
        userName,
        userRole,
      });
    }

    await updateRestaurant(restaurantId, {
      name: name.trim() || 'Dhaba Dost',
      address: address.trim(),
      phone: phone.trim(),
      gstin: gstin.trim().toUpperCase(),
      gst_mode: gstMode,
      gst_rate_bps: gstRateBps,
      device_series: (deviceSeries.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'A').slice(0, 3),
      cashier_max_discount_pct: Math.max(0, Math.min(100, Number(maxDiscountPct) || 0)),
    });
    setSavedMsg(true);
    window.setTimeout(() => setSavedMsg(false), 3000);
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim() || staffPin.trim().length < 4) return;
    await createStaff({
      restaurantId,
      name: staffName,
      phone: staffPhone,
      role: staffRole,
      pin: staffPin.trim(),
    });
    setStaffName('');
    setStaffPhone('');
    setStaffPin('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E5E4] bg-white p-4">
        <div>
          <div className="text-sm font-bold text-[#1C1917]">
            {lang === 'hi' ? 'सेटअप विज़ार्ड' : 'Onboarding Wizard'}
          </div>
          <div className="text-xs text-[#57534E]">
            {lang === 'hi'
              ? 'शुरू से ढाबा सेटअप करें'
              : 'Re-run quick setup for restaurant, GST, and template menu'}
          </div>
        </div>
        <Link
          to="/onboarding"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C2410C]/30 bg-[#FFF7ED] px-4 text-sm font-bold text-[#C2410C]"
        >
          <Sparkles className="h-4 w-4" />
          <span>{lang === 'hi' ? 'विज़ार्ड खोलें' : 'Open Wizard'}</span>
        </Link>
      </div>

      <form
        onSubmit={(e) => void handleSaveSettings(e)}
        className="space-y-4 rounded-xl border border-[#E7E5E4] bg-white p-4"
      >
        <h2 className="text-base font-bold text-[#1C1917]">
          {lang === 'hi' ? 'ढाबा / रेस्टोरेंट जानकारी' : 'Restaurant Settings'}
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'रेस्टोरेंट नाम' : 'Restaurant Name'}
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'फ़ोन नंबर' : 'Phone'}
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'पता' : 'Address'}
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">GSTIN</label>
            <input
              type="text"
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              placeholder="22AAAAA0000A1Z5"
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base uppercase focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#1C1917]">
                {lang === 'hi' ? 'UPI QR पेमेंट सेटिंग्स' : 'UPI QR Payment Settings'}
              </span>
              {!isOwner && (
                <span className="rounded-md border border-[#B45309]/30 bg-[#FFFBEB] px-2 py-0.5 text-xs font-bold text-[#B45309]">
                  {lang === 'hi' ? 'केवल मालिक बदल सकते हैं' : 'Owner only'}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#57534E]">
                  UPI ID
                </label>
                <input
                  type="text"
                  value={upiId}
                  disabled={!isOwner}
                  onChange={(e) => {
                    setUpiId(e.target.value);
                    setUpiError(null);
                  }}
                  placeholder="yourname@bank"
                  className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white px-3 text-base disabled:bg-[#F5F5F4] disabled:text-[#57534E] focus:border-[#C2410C] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#57534E]">
                  {lang === 'hi' ? 'दुकान / प्राप्तकर्ता का नाम' : 'Payee / Shop Name'}
                </label>
                <input
                  type="text"
                  value={upiPayeeName}
                  disabled={!isOwner}
                  onChange={(e) => {
                    setUpiPayeeName(e.target.value);
                    setUpiError(null);
                  }}
                  placeholder="Sharma Highway Dhaba"
                  className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white px-3 text-base disabled:bg-[#F5F5F4] disabled:text-[#57534E] focus:border-[#C2410C] focus:outline-none"
                />
              </div>
            </div>
            {upiError && (
              <div className="rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#B91C1C]">
                {upiError}
              </div>
            )}
            <p className="text-xs text-[#57534E]">
              {lang === 'hi'
                ? 'UPI बदलाव audit_logs में दर्ज होते हैं।'
                : 'All UPI ID & payee name changes are logged in audit_logs.'}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'GST मोड' : 'GST Mode'}
            </label>
            <select
              value={gstMode}
              onChange={(e) => setGstMode(e.target.value as GstMode)}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white px-3 text-base focus:border-[#C2410C] focus:outline-none"
            >
              <option value="off">Off (No GST)</option>
              <option value="exclusive">Exclusive (Add on top)</option>
              <option value="inclusive">Inclusive (Included in price)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'GST दर (%)' : 'GST Rate (%)'}
            </label>
            <select
              value={gstRateBps}
              onChange={(e) => setGstRateBps(Number(e.target.value))}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white px-3 text-base focus:border-[#C2410C] focus:outline-none"
            >
              {GST_RATES.map((r) => (
                <option key={r.bps} value={r.bps}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'डिवाइस बिल सीरीज़ (जैसे A, B)' : 'Device Series (A, B...)'}
            </label>
            <input
              type="text"
              maxLength={3}
              value={deviceSeries}
              onChange={(e) => setDeviceSeries(e.target.value.toUpperCase())}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base font-bold uppercase focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'कैशियर अधिकतम छूट (%)' : 'Cashier Max Discount %'}
            </label>
            <input
              type="number"
              min="0"
              max="100"
              value={maxDiscountPct}
              onChange={(e) => setMaxDiscountPct(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base font-bold tabular-nums focus:border-[#C2410C] focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-6 text-sm font-bold text-white hover:bg-[#9A3412]"
        >
          <Check className="h-5 w-5" />
          <span>{t('save', lang)}</span>
        </button>

        {savedMsg && (
          <div className="rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-3 py-2 text-sm font-semibold text-[#15803D]">
            {lang === 'hi' ? 'सेटिंग्स सेव हो गईं' : 'Settings saved successfully'}
          </div>
        )}
      </form>

      {/* Owner Cloud Sync (Supabase Auth) */}
      <section className="space-y-3 rounded-xl border border-[#E7E5E4] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#1C1917]">
              {lang === 'hi' ? 'क्लाउड सिंक (Supabase Auth)' : 'Cloud Sync Login (Multi-Device)'}
            </h2>
            <p className="text-xs text-[#57534E]">
              {lang === 'hi'
                ? 'वेटर और किचन फोन के बीच लाइव सिंक के लिए मालिक लॉगिन करें।'
                : 'Sign in as Owner to enable live RLS-secured sync across Waiter & Kitchen phones.'}
            </p>
          </div>
          <span
            className={`rounded-md border px-2.5 py-1 text-xs font-bold ${
              cloudSessionEmail
                ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                : 'border-[#E7E5E4] bg-[#FAFAF9] text-[#57534E]'
            }`}
          >
            {cloudSessionEmail ? (lang === 'hi' ? 'कनेक्टेड' : 'Connected') : (lang === 'hi' ? 'लोकल मोड' : 'Local Mode')}
          </span>
        </div>

        {cloudSessionEmail ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2.5">
              <span className="text-sm font-semibold text-[#1C1917]">{cloudSessionEmail}</span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={restoringCloud}
                  onClick={() => void handleRestoreFromCloud()}
                  className="min-h-[44px] rounded-xl border border-[#C2410C]/30 bg-[#FFF7ED] px-4 text-sm font-bold text-[#C2410C] disabled:opacity-60"
                >
                  {restoringCloud
                    ? lang === 'hi'
                      ? 'रीस्टोर हो रहा...'
                      : 'Restoring...'
                    : lang === 'hi'
                      ? 'क्लाउड से रीस्टोर'
                      : 'Restore from Cloud'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCloudSignOut()}
                  className="min-h-[44px] rounded-xl border border-[#E7E5E4] bg-white px-4 text-sm font-bold text-[#B91C1C]"
                >
                  {t('logout', lang)}
                </button>
              </div>
            </div>

            {currentUser?.role === 'owner' && (
              <div className="rounded-xl border border-[#E7E5E4] bg-white p-3 space-y-2">
                <div className="text-xs font-bold text-[#1C1917]">
                  {lang === 'hi' ? 'Owner PIN रीसेट करें (4 अंक)' : 'Reset Owner PIN (4 digits)'}
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={resetPinInput}
                    onChange={(e) => {
                      setResetPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                      setResetPinMsg(null);
                    }}
                    placeholder="••••"
                    className="min-h-[44px] w-32 rounded-xl border border-[#E7E5E4] px-3 text-center text-base font-bold tracking-widest tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={resetPinInput.length !== 4}
                    onClick={() => void handleResetOwnerPin()}
                    className="min-h-[44px] rounded-xl bg-[#1C1917] px-4 text-sm font-bold text-white disabled:opacity-50"
                  >
                    {lang === 'hi' ? 'PIN बदलें' : 'Update PIN'}
                  </button>
                </div>
                {resetPinMsg && (
                  <p className="text-xs font-semibold text-[#15803D]">{resetPinMsg}</p>
                )}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleCloudSignIn(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="email"
              required
              value={cloudEmail}
              onChange={(e) => setCloudEmail(e.target.value)}
              placeholder="owner@dhaba.com"
              className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-sm focus:border-[#C2410C] focus:outline-none"
            />
            <input
              type="password"
              required
              value={cloudPassword}
              onChange={(e) => setCloudPassword(e.target.value)}
              placeholder="Password"
              className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-sm focus:border-[#C2410C] focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[48px] rounded-xl bg-[#1C1917] px-4 text-sm font-bold text-white"
            >
              {lang === 'hi' ? 'क्लाउड कनेक्ट करें' : 'Connect Cloud Sync'}
            </button>
          </form>
        )}

        {cloudStatusMsg && (
          <p className="text-xs font-semibold text-[#57534E]">{cloudStatusMsg}</p>
        )}
      </section>

      {/* Staff Management */}
      <section className="space-y-3 rounded-xl border border-[#E7E5E4] bg-white p-4">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#C2410C]" />
          <h2 className="text-base font-bold text-[#1C1917]">
            {lang === 'hi' ? 'स्टाफ मैनेजमेंट' : 'Staff Management'}
          </h2>
        </div>

        <div className="space-y-2">
          {(staff ?? []).map((u) => (
            <div
              key={u.id}
              className="flex items-center justify-between rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3.5 py-2.5"
            >
              <div>
                <div className="text-sm font-bold text-[#1C1917]">{u.name}</div>
                {u.phone && <div className="text-xs text-[#57534E]">{u.phone}</div>}
              </div>
              <span className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 text-xs font-bold capitalize text-[#57534E]">
                {u.role}
              </span>
            </div>
          ))}
        </div>

        {isOwner ? (
          <form
            onSubmit={(e) => void handleAddStaff(e)}
            className="grid grid-cols-1 gap-2 border-t border-[#E7E5E4] pt-3 sm:grid-cols-2"
          >
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder={lang === 'hi' ? 'स्टाफ का नाम' : 'Staff name'}
              className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
            <input
              type="tel"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              placeholder={lang === 'hi' ? 'मोबाइल नंबर' : 'Phone'}
              className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as Role)}
              className="min-h-[48px] rounded-xl border border-[#E7E5E4] bg-white px-3 text-base focus:border-[#C2410C] focus:outline-none"
            >
              <option value="cashier">{t('roleCashier', lang)}</option>
              <option value="waiter">{t('roleWaiter', lang)}</option>
              <option value="kitchen">{t('roleKitchen', lang)}</option>
              <option value="owner">{t('roleOwner', lang)}</option>
            </select>
            <input
              type="password"
              inputMode="numeric"
              minLength={4}
              maxLength={6}
              required
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, ''))}
              placeholder={lang === 'hi' ? '4 अंकों का PIN' : '4-digit PIN'}
              className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-3 text-base tabular-nums focus:border-[#C2410C] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1C1917] px-4 text-sm font-bold text-white sm:col-span-2"
            >
              <UserPlus className="h-5 w-5" />
              <span>{lang === 'hi' ? 'नया स्टाफ जोड़ें' : 'Add Staff Member'}</span>
            </button>
          </form>
        ) : (
          <p className="border-t border-[#E7E5E4] pt-2 text-xs text-[#57534E]">
            {lang === 'hi'
              ? 'नया स्टाफ केवल मालिक (Owner) जोड़ सकते हैं।'
              : 'Only the Owner can add new staff members.'}
          </p>
        )}
      </section>
    </div>
  );
}

// ── Subscription ───────────────────────────────────────────────────────────────

function SubscriptionSection({
  restaurantId,
  lang,
}: {
  restaurantId: string;
  lang: 'hi' | 'en';
}) {
  const navigate = useNavigate();
  const restaurant = useLiveQuery(() => db.restaurants.get(restaurantId), [restaurantId]);
  const currentPlanId: PlanId = restaurant?.plan_id ?? 'pro';
  const [selectedPlan, setSelectedPlan] = useState<(typeof PLANS)[number] | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [dodoBusyPlanId, setDodoBusyPlanId] = useState<PlanId | null>(null);
  const [dodoError, setDodoError] = useState<string | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [paymentHistory, setPaymentHistory] = useState<SaasPaymentRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [entitlementState, setEntitlementState] = useState<{
    source: 'server' | 'cache' | 'none';
    entitlement: Entitlement | null;
  }>({ source: 'none', entitlement: null });

  const loadPayments = async () => {
    setHistoryLoading(true);
    try {
      const res = await listSaasPayments(restaurantId);
      setPaymentHistory(res.payments);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchServerEntitlement(restaurantId).then((res) => {
      if (active) setEntitlementState(res);
    });
    void loadPayments();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  const daysLeft = useMemo(() => {
    if (!restaurant?.trial_ends_at) return 14;
    const diff = new Date(restaurant.trial_ends_at).getTime() - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }, [restaurant?.trial_ends_at]);

  const subscriptionPayee = resolveSubscriptionPayee(APP_CONFIG);

  const getPlanAmountPaise = (monthlyPaise: number) =>
    billingCycle === 'yearly' ? monthlyPaise * 10 : monthlyPaise;

  const paymentIntent = useMemo(() => {
    if (!selectedPlan || selectedPlan.pricePaise <= 0 || !subscriptionPayee.available) return null;
    try {
      return localUpiQrProvider.createIntent({
        upiId: subscriptionPayee.upiId,
        payeeName: subscriptionPayee.payeeName,
        amountPaise: getPlanAmountPaise(selectedPlan.pricePaise),
        note: `Dhaba Dost ${selectedPlan.name} ${billingCycle}`,
      });
    } catch {
      return null;
    }
  }, [selectedPlan, subscriptionPayee, billingCycle]);

  const handleDodoCheckout = async (plan: (typeof PLANS)[number]) => {
    if (dodoBusyPlanId || plan.pricePaise <= 0) return;
    setDodoError(null);
    setDodoBusyPlanId(plan.id);
    try {
      const session = await getCloudSession();
      const customerEmail = session.email?.trim() ?? '';
      if (!session.signedIn || !customerEmail) {
        setDodoError(
          lang === 'hi'
            ? 'ऑनलाइन पेमेंट के लिए पहले मालिक अकाउंट से लॉगिन करें।'
            : 'Please sign in with your owner cloud account first to pay online.'
        );
        return;
      }

      const res = await startDodoCheckout({
        restaurantId,
        planId: plan.id,
        billingCycle,
        customerEmail,
        customerName: restaurant?.name ?? 'Dhaba Owner',
        returnUrl: `${window.location.origin}/more?tab=subscription&checkout=done`,
      });

      if (!res.ok) {
        if (res.error === 'OFFLINE') {
          setDodoError(
            lang === 'hi'
              ? 'ऑनलाइन पेमेंट के लिए इंटरनेट चालू करें।'
              : 'Connect to the internet to start online checkout.'
          );
        } else if (res.error === 'NOT_CONFIGURED') {
          setDodoError(
            lang === 'hi'
              ? 'क्लाउड पेमेंट अभी कॉन्फ़िगर नहीं है।'
              : 'Cloud checkout is not configured yet.'
          );
        } else {
          setDodoError(res.error);
        }
        return;
      }

      window.location.assign(res.checkoutUrl);
    } finally {
      setDodoBusyPlanId(null);
    }
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!selectedPlan || !paymentIntent || submitting) return;

    const cleanUtr = normalizeUtr(utrInput);
    if (!isValidUtr(cleanUtr)) {
      setSubmitError(mapUtrSubmissionError('INVALID_UTR', lang));
      return;
    }

    setSubmitting(true);
    try {
      // Server RPC verifies signed-in Owner + restaurant, reads price from public.plans,
      // rejects duplicate UTR, saves status='created' & verification_state='verification_pending'.
      // Plan is NEVER activated here.
      const res = await submitManualUpiPayment({
        planId: selectedPlan.id,
        billingCycle,
        utr: cleanUtr,
        referenceNote: paymentIntent.transactionRef,
      });

      if (!res.ok) {
        setSubmitError(mapUtrSubmissionError(res.error, lang));
        return;
      }

      setPaymentHistory((prev) => [res.payment, ...prev]);
      setUtrInput('');
      setSelectedPlan(null);
      navigate('/payment-status', {
        state: {
          planName: selectedPlan.name,
          billingCycle: res.payment.billing_cycle,
          amountPaise: res.payment.amount_paise,
          dhabaName: restaurant?.name ?? 'Dhaba Dost',
          phone: restaurant?.phone ?? '',
          utr: res.payment.utr ?? cleanUtr,
          ref: res.payment.reference_note ?? paymentIntent.transactionRef,
          submittedAt: res.payment.created_at,
          status: 'verification_pending',
        },
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Trial Banner */}
      <div className="rounded-xl border border-[#C2410C]/30 bg-[#FFF7ED] p-4 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-base font-bold text-[#C2410C]">
              {lang === 'hi'
                ? `14 दिन का ${currentPlanId.charAt(0).toUpperCase() + currentPlanId.slice(1)} ट्रायल चालू है`
                : `14-Day ${currentPlanId.charAt(0).toUpperCase() + currentPlanId.slice(1)} Trial Active`}
            </div>
            <p className="mt-0.5 text-sm text-[#1C1917]">
              {lang === 'hi'
                ? `अभी आपका प्लान: ${currentPlanId.toUpperCase()} • ${daysLeft} दिन बाकी`
                : `Current Plan: ${currentPlanId.toUpperCase()} • ${daysLeft} days left`}
            </p>
          </div>
          <Crown className="h-7 w-7 text-[#C2410C]" />
        </div>
        <p className="text-xs text-[#57534E]">
          {lang === 'hi'
            ? 'हमारे UPI QR से पेमेंट करके UTR सबमिट करें। एडमिन कन्फर्म करते ही आपका प्लान चालू हो जाएगा।'
            : 'Pay via our UPI QR and submit your UTR. Your status stays "Verification pending" until Admin approves and activates the plan.'}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Link
            to="/pricing"
            className="text-xs font-bold text-[#C2410C] underline underline-offset-2"
          >
            {lang === 'hi' ? 'पब्लिक प्राइसिंग / लैंडिंग पेज खोलें →' : 'Open public Landing / Pricing page →'}
          </Link>
          <span className="rounded-md border border-[#E7E5E4] bg-white px-2 py-0.5 text-[11px] font-bold text-[#57534E]">
            {entitlementState.source === 'server'
              ? 'Server Entitlement: Live'
              : entitlementState.source === 'cache'
                ? 'Entitlement: Offline Cache'
                : 'Entitlement: Local Trial'}
          </span>
        </div>
      </div>

      {/* Payment Unavailable Banner when VITE_BILLING_UPI_ID is missing */}
      {selectedPlan && !subscriptionPayee.available && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#1C1917]">
                {lang === 'hi'
                  ? 'पेमेंट उपलब्ध नहीं है, WhatsApp पर सहायता से संपर्क करें'
                  : 'Payment is not available, contact support on WhatsApp'}
              </h3>
              <p className="mt-1 text-xs text-[#57534E]">
                {lang === 'hi'
                  ? `${selectedPlan.name} प्लान चालू करने के लिए नीचे WhatsApp पर संदेश भेजें।`
                  : `Message us on WhatsApp below to activate the ${selectedPlan.name} plan.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPlan(null)}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#E7E5E4] bg-white px-3 text-xs font-semibold text-[#1C1917]"
            >
              <X className="h-4 w-4" />
              <span>{t('close', lang)}</span>
            </button>
          </div>
          <a
            href={buildSupportWhatsAppUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#15803D] px-4 text-sm font-bold text-white hover:bg-[#166534]"
          >
            <span>{lang === 'hi' ? 'WhatsApp सहायता' : 'WhatsApp Support'}</span>
          </a>
        </div>
      )}

      {/* UPI QR Payment Modal / Panel */}
      {selectedPlan && paymentIntent && (
        <div className="rounded-xl border-2 border-[#C2410C] bg-white p-4 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-[#1C1917]">
                {lang === 'hi'
                  ? `${selectedPlan.name} प्लान पेमेंट (UPI QR)`
                  : `Pay for ${selectedPlan.name} Plan (UPI QR)`}
              </h3>
              <p className="text-sm text-[#57534E]">
                {lang === 'hi'
                  ? 'QR स्कैन करें, पेमेंट करें और नीचे UTR नंबर सबमिट करें।'
                  : 'Scan the QR, pay the exact amount, and submit your UTR below.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedPlan(null);
                setSubmitError(null);
              }}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#E7E5E4] px-3 text-sm font-semibold text-[#1C1917]"
            >
              <X className="h-4 w-4" />
              <span>{t('close', lang)}</span>
            </button>
          </div>

          <div className="flex flex-col items-center gap-2 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-4 text-center">
            <div className="rounded-xl border border-[#E7E5E4] bg-white p-3">
              <QRCodeSVG value={paymentIntent.qrUri} size={196} level="M" />
            </div>
            <div className="text-2xl font-bold text-[#C2410C] tabular-nums">
              {formatRupees(paymentIntent.amountPaise, true)}
            </div>
            <div className="text-sm font-bold text-[#1C1917]">{paymentIntent.payeeName}</div>
            <div className="text-xs font-semibold text-[#57534E]">{paymentIntent.upiId}</div>
            <div className="text-xs font-mono text-[#57534E]">Ref: {paymentIntent.transactionRef}</div>
          </div>

          <form onSubmit={handleSubmitUtr} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#57534E]">
                {lang === 'hi' ? '12 अंकों का UTR / रेफरेंस नंबर' : '12-digit UTR / Reference Number'}
              </label>
              <input
                type="text"
                required
                value={utrInput}
                onChange={(e) => {
                  setUtrInput(e.target.value);
                  setSubmitError(null);
                }}
                placeholder="e.g. 436123456789"
                className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base font-mono focus:border-[#C2410C] focus:outline-none"
              />
            </div>
            {submitError && (
              <div className="rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#B91C1C]">
                {submitError}
              </div>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#15803D] px-4 text-sm font-bold text-white hover:bg-[#166534] disabled:opacity-60"
            >
              {submitting
                ? lang === 'hi'
                  ? 'सेव हो रहा है...'
                  : 'Saving to server...'
                : lang === 'hi'
                  ? 'UTR सबमिट करें (Verification pending)'
                  : 'Submit UTR for Verification'}
            </button>
          </form>
        </div>
      )}

      {/* Database-Backed Payment History */}
      <div className="rounded-xl border border-[#E7E5E4] bg-white p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1C1917]">
            {lang === 'hi' ? 'सबमिट किए गए पेमेंट (Database)' : 'Payment History'}
          </h3>
          <button
            type="button"
            onClick={() => void loadPayments()}
            className="text-xs font-bold text-[#C2410C] underline cursor-pointer"
          >
            {lang === 'hi' ? 'रिफ्रेश' : 'Refresh'}
          </button>
        </div>
        {historyLoading ? (
          <p className="text-xs text-[#57534E]">{t('loading', lang)}</p>
        ) : paymentHistory.length === 0 ? (
          <p className="text-xs text-[#57534E]">
            {lang === 'hi' ? 'अभी कोई प्लान पेमेंट रिकॉर्ड नहीं मिला।' : 'No subscription payments recorded yet.'}
          </p>
        ) : (
          paymentHistory.map((req) => (
            <div
              key={req.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3 py-2.5"
            >
              <div>
                <div className="text-sm font-bold text-[#1C1917]">
                  {req.plan_id.toUpperCase()} ({req.billing_cycle}) · {formatRupees(req.amount_paise)}
                </div>
                <div className="text-xs font-mono text-[#57534E]">
                  UTR: {req.utr ?? '—'} {req.reference_note ? `· Ref: ${req.reference_note}` : ''}
                </div>
              </div>
              <span
                className={`rounded-md border px-2.5 py-1 text-xs font-bold ${
                  req.verification_state === 'confirmed' || req.verification_state === 'approved'
                    ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                    : req.verification_state === 'rejected' || req.verification_state === 'revoked'
                      ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
                      : 'border-[#B45309]/30 bg-[#FFFBEB] text-[#B45309]'
                }`}
              >
                {req.verification_state === 'verification_pending'
                  ? lang === 'hi'
                    ? 'वेरिफिकेशन बाकी (Verification pending)'
                    : 'Verification pending'
                  : req.verification_state}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Billing Cycle Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E5E4] bg-white p-3">
        <span className="text-sm font-bold text-[#1C1917]">
          {lang === 'hi' ? 'बिलिंग चक्र चुनें' : 'Billing Cycle'}
        </span>
        <div className="inline-flex rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-1">
          <button
            type="button"
            onClick={() => {
              setBillingCycle('monthly');
              setDodoError(null);
            }}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-bold transition-colors cursor-pointer ${
              billingCycle === 'monthly'
                ? 'bg-[#C2410C] text-white'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            {lang === 'hi' ? 'मासिक' : 'Monthly'}
          </button>
          <button
            type="button"
            onClick={() => {
              setBillingCycle('yearly');
              setDodoError(null);
            }}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-bold transition-colors cursor-pointer ${
              billingCycle === 'yearly'
                ? 'bg-[#C2410C] text-white'
                : 'text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            {lang === 'hi' ? 'सालाना (2 माह बचत)' : 'Yearly (Save 2 mo)'}
          </button>
        </div>
      </div>

      {APP_CONFIG.enableDodo && dodoError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-sm font-semibold text-[#B91C1C]"
        >
          <span>{dodoError}</span>
          <button
            type="button"
            onClick={() => setDodoError(null)}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[#B91C1C]/30 bg-white px-2.5 text-xs font-bold text-[#B91C1C] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            <span>{t('close', lang)}</span>
          </button>
        </div>
      )}

      {/* Plan Comparison Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((plan) => {
          const isActive = currentPlanId === plan.id;
          const isDodoLoading = dodoBusyPlanId === plan.id;
          const displayPaise = getPlanAmountPaise(plan.pricePaise);
          return (
            <div
              key={plan.id}
              className={`flex flex-col justify-between rounded-xl border bg-white p-4 ${
                isActive ? 'border-2 border-[#C2410C]' : 'border-[#E7E5E4]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-[#1C1917]">{plan.name}</h3>
                  {isActive && (
                    <span className="rounded-md bg-[#FFF7ED] px-2 py-0.5 text-xs font-bold text-[#C2410C]">
                      {lang === 'hi' ? 'चालू' : 'Active'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#57534E]">{plan.target}</p>

                <div className="my-3 text-3xl font-bold text-[#1C1917] tabular-nums">
                  {formatRupees(displayPaise)}
                  <span className="text-sm font-medium text-[#57534E]">
                    /{billingCycle === 'yearly' ? (lang === 'hi' ? 'साल' : 'yr') : lang === 'hi' ? 'माह' : 'mo'}
                  </span>
                </div>

                <ul className="space-y-2 text-sm text-[#1C1917]">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {plan.pricePaise === 0 || isActive ? (
                <button
                  type="button"
                  disabled={isActive}
                  onClick={() => {
                    if (plan.pricePaise === 0) {
                      void updateRestaurant(restaurantId, { plan_id: 'free' });
                    }
                  }}
                  className={`mt-4 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 text-sm font-bold transition-colors ${
                    isActive
                      ? 'border border-[#E7E5E4] bg-[#FAFAF9] text-[#57534E]'
                      : 'bg-[#C2410C] text-white hover:bg-[#9A3412] cursor-pointer'
                  }`}
                >
                  {isActive
                    ? lang === 'hi'
                      ? 'वर्तमान प्लान'
                      : 'Current Plan'
                    : lang === 'hi'
                      ? 'फ्री प्लान चुनें'
                      : 'Switch to Free'}
                </button>
              ) : (
                <div className="mt-4 flex flex-col gap-2">
                  {APP_CONFIG.enableDodo && (
                    <button
                      type="button"
                      disabled={dodoBusyPlanId !== null}
                      onClick={() => void handleDodoCheckout(plan)}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white transition-colors hover:bg-[#9A3412] disabled:opacity-60 cursor-pointer"
                    >
                      <CreditCard className="h-4 w-4 shrink-0" />
                      <span>
                        {isDodoLoading
                          ? lang === 'hi'
                            ? 'चेकआउट खुल रहा है...'
                            : 'Opening Checkout...'
                          : lang === 'hi'
                            ? 'ऑनलाइन पेमेंट (Dodo)'
                            : 'Pay Online (Dodo)'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={dodoBusyPlanId !== null}
                    onClick={() => {
                      setSubmitError(null);
                      setDodoError(null);
                      setSelectedPlan(plan);
                    }}
                    className={`inline-flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer ${
                      APP_CONFIG.enableDodo
                        ? 'border border-[#D6D3D1] bg-white text-[#1C1917] hover:bg-[#F5F5F4]'
                        : 'bg-[#C2410C] text-white hover:bg-[#9A3412]'
                    }`}
                  >
                    {lang === 'hi' ? 'UPI QR से अपग्रेड करें' : 'Upgrade via UPI QR'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
