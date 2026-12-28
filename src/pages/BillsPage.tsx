import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Ban,
  MessageCircle,
  Printer,
  ReceiptText,
  Search,
  X,
} from 'lucide-react';
import { db } from '@/lib/db';
import { cancelBillWithReason } from '@/lib/dataLayer';
import { buildWhatsAppBillUrl, formatRupees } from '@/lib/billing';
import { getTodayKey } from '@/lib/billNumber';
import { itemLabel, t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Bill, PaymentMode } from '@/types/domain';

type DateFilter = 'today' | 'last7' | 'all';

function modeLabel(mode: PaymentMode, lang: 'hi' | 'en'): string {
  switch (mode) {
    case 'cash':
      return t('cash', lang);
    case 'upi':
      return t('upi', lang);
    case 'card':
      return t('card', lang);
    case 'udhaar':
      return t('udhaar', lang);
  }
}

export function BillsPage() {
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const lang = useAppStore((s) => s.language);

  const [query, setQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<DateFilter>('today');
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>('58mm');
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  const restaurant = useLiveQuery(
    async () => (restaurantId ? db.restaurants.get(restaurantId) : undefined),
    [restaurantId]
  );

  const bills = useLiveQuery(
    async () => {
      if (!restaurantId) return [];
      const rows = await db.bills.where('restaurant_id').equals(restaurantId).toArray();
      return rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    },
    [restaurantId],
    []
  );

  const filteredBills = useMemo(() => {
    const todayKey = getTodayKey();
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const sevenDaysKey = getTodayKey(sevenDaysAgo);
    const q = query.trim().toLowerCase();

    return (bills ?? []).filter((bill) => {
      const billDateKey = getTodayKey(new Date(bill.created_at));
      if (dateFilter === 'today' && billDateKey !== todayKey) return false;
      if (dateFilter === 'last7' && billDateKey < sevenDaysKey) return false;
      if (q) {
        const hitNo = bill.bill_no.toLowerCase().includes(q);
        const hitTable = bill.table_label.toLowerCase().includes(q);
        if (!hitNo && !hitTable) return false;
      }
      return true;
    });
  }, [bills, dateFilter, query]);

  const summary = useMemo(() => {
    const finalBills = filteredBills.filter((b) => b.status === 'final');
    const cancelledCount = filteredBills.filter((b) => b.status === 'cancelled').length;
    const totalPaise = finalBills.reduce((s, b) => s + b.total_paise, 0);
    return {
      finalCount: finalBills.length,
      cancelledCount,
      totalPaise,
    };
  }, [filteredBills]);

  const handleOpenBill = (bill: Bill) => {
    setSelectedBill(bill);
    setShowCancelForm(false);
    setCancelReason('');
    setCancelError('');
  };

  const handlePrint = () => {
    if (!selectedBill) return;
    document.documentElement.style.setProperty('--receipt-width', paperWidth);
    window.print();
  };

  const handleConfirmCancel = async () => {
    if (!selectedBill || !restaurantId) return;
    if (!cancelReason.trim()) {
      setCancelError(
        lang === 'hi'
          ? 'बिल रद्द करने का कारण लिखना ज़रूरी है'
          : 'Cancellation reason is required'
      );
      return;
    }
    setIsCancelling(true);
    setCancelError('');
    try {
      const updated = await cancelBillWithReason({
        restaurantId,
        billId: selectedBill.id,
        reason: cancelReason,
        userId: currentUser?.id ?? 'system',
        userName: currentUser?.name ?? 'Staff',
      });
      setSelectedBill(updated);
      setShowCancelForm(false);
      setCancelReason('');
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Failed to cancel bill');
    } finally {
      setIsCancelling(false);
    }
  };

  const whatsappUrl = selectedBill
    ? buildWhatsAppBillUrl({
        restaurantName: restaurant?.name ?? 'Dhaba Dost',
        billNo: selectedBill.bill_no,
        totalPaise: selectedBill.total_paise,
        itemsSummary: selectedBill.items
          .map((i) => `${i.name} (${i.variant_label}) x${i.qty} = ${formatRupees(i.line_total_paise)}`)
          .join('\n'),
      })
    : '#';

  const filterButtons: { id: DateFilter; label: string }[] = [
    { id: 'today', label: lang === 'hi' ? 'आज' : 'Today' },
    { id: 'last7', label: lang === 'hi' ? 'पिछले 7 दिन' : 'Last 7 Days' },
    { id: 'all', label: t('all', lang) },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-6 w-6 text-[#C2410C]" />
          <h1 className="text-xl font-bold text-[#1C1917]">{t('navBills', lang)}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <span className="rounded-lg border border-[#E7E5E4] bg-white px-3 py-1.5 text-[#1C1917] tabular-nums">
            {lang === 'hi' ? 'पक्के बिल' : 'Final'}: {summary.finalCount}
          </span>
          <span className="rounded-lg border border-[#E7E5E4] bg-white px-3 py-1.5 text-[#15803D] tabular-nums">
            {formatRupees(summary.totalPaise)}
          </span>
          {summary.cancelledCount > 0 && (
            <span className="rounded-lg border border-[#B91C1C]/20 bg-[#FEF2F2] px-3 py-1.5 text-[#B91C1C] tabular-nums">
              {t('billCancelled', lang)}: {summary.cancelledCount}
            </span>
          )}
        </div>
      </div>

      {/* Search & Date Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#57534E]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'hi'
                ? 'बिल नंबर या टेबल खोजें...'
                : 'Search bill no. or table...'
            }
            className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white pl-10 pr-4 text-base text-[#1C1917] placeholder:text-[#57534E] focus:border-[#C2410C] focus:outline-none"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto">
          {filterButtons.map((btn) => {
            const active = dateFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setDateFilter(btn.id)}
                className={`min-h-[48px] shrink-0 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                  active
                    ? 'border-[#C2410C] bg-[#C2410C] text-white'
                    : 'border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#FAFAF9]'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bills List */}
      {filteredBills.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#E7E5E4] bg-white px-6 py-16 text-center">
          <ReceiptText className="mb-3 h-10 w-10 text-[#57534E]" />
          <p className="text-base font-semibold text-[#1C1917]">
            {lang === 'hi' ? 'कोई बिल नहीं मिला' : 'No bills found'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredBills.map((bill) => {
            const isCancelled = bill.status === 'cancelled';
            const dt = new Date(bill.created_at);
            const timeStr = dt.toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            });
            const dateStr = dt.toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
            });
            const primaryModes = Array.from(new Set(bill.payments.map((p) => modeLabel(p.mode, lang)))).join(' + ');

            return (
              <button
                key={bill.id}
                type="button"
                onClick={() => handleOpenBill(bill)}
                className="flex min-h-[72px] w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E5E4] bg-white p-4 text-left transition-colors hover:border-[#C2410C]/40"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-[#1C1917] tabular-nums">
                      {bill.bill_no}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-bold ${
                        isCancelled
                          ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
                          : 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                      }`}
                    >
                      {isCancelled ? t('billCancelled', lang) : t('billFinal', lang)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-[#57534E]">
                    <span className="font-semibold text-[#1C1917]">{bill.table_label}</span>
                    <span>
                      {dateStr}, {timeStr}
                    </span>
                    {primaryModes && <span>{primaryModes}</span>}
                    <span>
                      {bill.items.reduce((s, i) => s + i.qty, 0)} {t('itemsInCart', lang)}
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <div
                    className={`text-xl font-bold tabular-nums ${
                      isCancelled ? 'text-[#B91C1C] line-through' : 'text-[#1C1917]'
                    }`}
                  >
                    {formatRupees(bill.total_paise)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Bill Detail / Print Modal */}
      {selectedBill && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"
        >
          <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#E7E5E4] bg-white shadow-lg">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
              <div>
                <h2 className="text-lg font-bold text-[#1C1917] tabular-nums">
                  {selectedBill.bill_no}
                </h2>
                <p className="text-xs text-[#57534E]">
                  {selectedBill.table_label} •{' '}
                  {new Date(selectedBill.created_at).toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBill(null)}
                className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-[#E7E5E4] px-3 text-sm font-semibold text-[#1C1917]"
              >
                <X className="h-5 w-5" />
                <span>{t('close', lang)}</span>
              </button>
            </div>

            {/* Scrollable Receipt Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {selectedBill.status === 'cancelled' && (
                <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
                  <div className="font-bold">
                    {t('billCancelled', lang)}
                    {selectedBill.cancelled_by ? ` — ${selectedBill.cancelled_by}` : ''}
                  </div>
                  {selectedBill.cancel_reason && (
                    <p className="mt-0.5">{selectedBill.cancel_reason}</p>
                  )}
                </div>
              )}

              {/* Thermal Receipt Preview (also used for window.print) */}
              <div
                id="thermal-receipt-root"
                className="rounded-xl border border-dashed border-[#D6D3D1] bg-[#FAFAF9] p-4 font-mono text-sm text-[#1C1917]"
              >
                <div className="text-center">
                  <div className="text-base font-bold">{restaurant?.name ?? 'Dhaba Dost'}</div>
                  {restaurant?.address && (
                    <div className="text-xs text-[#57534E]">{restaurant.address}</div>
                  )}
                  {restaurant?.phone && (
                    <div className="text-xs text-[#57534E]">Ph: {restaurant.phone}</div>
                  )}
                  {restaurant?.gstin && (
                    <div className="text-xs text-[#57534E]">GSTIN: {restaurant.gstin}</div>
                  )}
                </div>

                <div className="my-2 border-t border-dashed border-[#D6D3D1]" />
                <div className="flex justify-between text-xs">
                  <span>Bill: {selectedBill.bill_no}</span>
                  <span>{selectedBill.table_label}</span>
                </div>
                <div className="text-xs text-[#57534E]">
                  {new Date(selectedBill.created_at).toLocaleString('en-IN')}
                </div>
                <div className="my-2 border-t border-dashed border-[#D6D3D1]" />

                <div className="space-y-1.5">
                  {selectedBill.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between gap-2 text-xs">
                      <span className="min-w-0 flex-1">
                        {itemLabel(item, lang)} ({item.variant_label}) ×{item.qty}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {formatRupees(item.line_total_paise)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="my-2 border-t border-dashed border-[#D6D3D1]" />
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>{t('subtotal', lang)}</span>
                    <span className="tabular-nums">{formatRupees(selectedBill.subtotal_paise)}</span>
                  </div>
                  {selectedBill.discount_paise > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>
                        {t('discount', lang)}
                        {selectedBill.discount_label ? ` (${selectedBill.discount_label})` : ''}
                      </span>
                      <span className="tabular-nums">
                        -{formatRupees(selectedBill.discount_paise)}
                      </span>
                    </div>
                  )}
                  {selectedBill.cgst_paise > 0 && (
                    <div className="flex justify-between">
                      <span>{t('cgst', lang)}</span>
                      <span className="tabular-nums">{formatRupees(selectedBill.cgst_paise, true)}</span>
                    </div>
                  )}
                  {selectedBill.sgst_paise > 0 && (
                    <div className="flex justify-between">
                      <span>{t('sgst', lang)}</span>
                      <span className="tabular-nums">{formatRupees(selectedBill.sgst_paise, true)}</span>
                    </div>
                  )}
                  {selectedBill.round_off_paise !== 0 && (
                    <div className="flex justify-between">
                      <span>{t('roundOff', lang)}</span>
                      <span className="tabular-nums">
                        {formatRupees(selectedBill.round_off_paise, true)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-dashed border-[#D6D3D1] pt-1.5 text-base font-bold">
                    <span>{t('grandTotal', lang)}</span>
                    <span className="tabular-nums">{formatRupees(selectedBill.total_paise)}</span>
                  </div>
                </div>

                <div className="my-2 border-t border-dashed border-[#D6D3D1]" />
                <div className="space-y-0.5 text-xs">
                  {selectedBill.payments.map((p) => (
                    <div key={p.id} className="flex justify-between">
                      <span>
                        {modeLabel(p.mode, lang)}
                        {p.customer_name ? ` (${p.customer_name})` : ''}
                      </span>
                      <span className="tabular-nums">{formatRupees(p.amount_paise)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 text-center text-xs text-[#57534E]">
                  {selectedBill.status === 'cancelled'
                    ? '*** CANCELLED ***'
                    : 'Dhanyavaad! Fir aaiyega'}
                </div>
              </div>

              {/* Paper Width Selector */}
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-[#57534E]">
                  {lang === 'hi' ? 'प्रिंटर पेपर:' : 'Paper Size:'}
                </span>
                {(['58mm', '80mm'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPaperWidth(w)}
                    className={`min-h-[40px] rounded-lg border px-3 text-sm font-semibold ${
                      paperWidth === w
                        ? 'border-[#C2410C] bg-[#FFF7ED] text-[#C2410C]'
                        : 'border-[#E7E5E4] bg-white text-[#1C1917]'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>

              {/* Cancel Bill Form (Immutable rule: only cancel with required reason) */}
              {selectedBill.status === 'final' && showCancelForm && (
                <div className="space-y-2.5 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] p-3">
                  <label className="block text-sm font-bold text-[#B91C1C]">
                    {t('cancelBillReason', lang)}
                  </label>
                  <input
                    type="text"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder={
                      lang === 'hi'
                        ? 'उदा. गलत आइटम जुड़ गया'
                        : 'e.g. Wrong item added'
                    }
                    className="min-h-[48px] w-full rounded-xl border border-[#B91C1C]/30 bg-white px-3 text-base text-[#1C1917] focus:border-[#B91C1C] focus:outline-none"
                  />
                  {cancelError && (
                    <p className="text-sm font-semibold text-[#B91C1C]">{cancelError}</p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isCancelling}
                      onClick={() => void handleConfirmCancel()}
                      className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-bold text-white disabled:opacity-60"
                    >
                      <Ban className="h-4 w-4" />
                      <span>
                        {lang === 'hi' ? 'पक्का रद्द करें' : 'Confirm Cancel'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCancelForm(false)}
                      className="min-h-[48px] rounded-xl border border-[#E7E5E4] bg-white px-4 text-sm font-semibold text-[#1C1917]"
                    >
                      {t('back', lang)}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap gap-2 border-t border-[#E7E5E4] bg-[#FAFAF9] p-3">
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white hover:bg-[#9A3412]"
              >
                <Printer className="h-5 w-5" />
                <span>{t('printReceipt', lang)}</span>
              </button>

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-4 text-sm font-bold text-[#15803D]"
              >
                <MessageCircle className="h-5 w-5" />
                <span>{t('whatsappShare', lang)}</span>
              </a>

              {selectedBill.status === 'final' && !showCancelForm && (
                <button
                  type="button"
                  onClick={() => setShowCancelForm(true)}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#B91C1C]/30 bg-white px-4 text-sm font-bold text-[#B91C1C]"
                >
                  <Ban className="h-5 w-5" />
                  <span>{lang === 'hi' ? 'बिल रद्द करें' : 'Cancel Bill'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
