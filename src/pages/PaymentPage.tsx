import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Banknote,
  QrCode,
  CreditCard,
  BookOpen,
  CheckCircle2,
  Printer,
  MessageCircle,
  UserPlus,
  AlertCircle,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { db } from '@/lib/db';
import { addCustomer, finaliseBill } from '@/lib/dataLayer';
import {
  buildWhatsAppBillUrl,
  calculateBillTotals,
  discountFromPercent,
  formatRupees,
  parseRupeesToPaise,
} from '@/lib/billing';
import {
  localUpiQrProvider,
  validateUpiId,
  type PaymentConfirmation,
  type PaymentIntent,
} from '@/lib/paymentProvider';
import { itemLabel, t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Bill, GstMode, PaymentMode } from '@/types/domain';
import { Badge, Button, Card, EmptyState } from '@/components/ui/Primitives';
import { PrintReceiptModal } from '@/components/PrintReceiptModal';

export function PaymentPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const language = useAppStore((s) => s.language);

  const [discountType, setDiscountType] = useState<'pct' | 'rs'>('pct');
  const [discountInput, setDiscountInput] = useState('');
  const [gstOverride, setGstOverride] = useState<GstMode | null>(null);

  const [mode, setMode] = useState<PaymentMode>('cash');
  const [splitMode, setSplitMode] = useState(false);
  const [splitSecondMode, setSplitSecondMode] = useState<PaymentMode>('upi');
  const [splitFirstAmountInput, setSplitFirstAmountInput] = useState('');

  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [finalBill, setFinalBill] = useState<Bill | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printUnpaidOpen, setPrintUnpaidOpen] = useState(false);
  const [upiAttemptSeq, setUpiAttemptSeq] = useState(1);
  const [upiConfirmation, setUpiConfirmation] = useState<PaymentConfirmation | null>(null);

  const restaurant = useLiveQuery(
    () => (restaurantId ? db.restaurants.get(restaurantId) : undefined),
    [restaurantId]
  );

  const order = useLiveQuery(
    () => (orderId ? db.orders.get(orderId) : undefined),
    [orderId]
  );

  const orderItems =
    useLiveQuery(
      () =>
        orderId
          ? db.order_items.where('order_id').equals(orderId).toArray()
          : [],
      [orderId]
    ) ?? [];

  const customers =
    useLiveQuery(
      () =>
        restaurantId
          ? db.customers.where('restaurant_id').equals(restaurantId).toArray()
          : [],
      [restaurantId]
    ) ?? [];

  useEffect(() => {
    if (restaurant && gstOverride === null) {
      setGstOverride(restaurant.gst_mode);
    }
  }, [restaurant, gstOverride]);

  const activeItems = orderItems.filter((oi) => !oi.cancelled);
  const rawSubtotalPaise = activeItems.reduce(
    (sum, oi) => sum + oi.qty * oi.price_snapshot_paise,
    0
  );

  const discountPaise = useMemo(() => {
    if (!discountInput.trim()) return 0;
    if (discountType === 'pct') {
      const pct = Number.parseFloat(discountInput) || 0;
      return discountFromPercent(rawSubtotalPaise, pct);
    }
    return parseRupeesToPaise(discountInput);
  }, [discountInput, discountType, rawSubtotalPaise]);

  const maxCashierDiscountPct = restaurant?.cashier_max_discount_pct ?? 100;
  const effectiveDiscountPct =
    rawSubtotalPaise > 0 ? (discountPaise / rawSubtotalPaise) * 100 : 0;
  const isCashierOverLimit =
    currentUser?.role === 'cashier' && effectiveDiscountPct > maxCashierDiscountPct + 0.01;

  const effectiveGstMode: GstMode = gstOverride ?? restaurant?.gst_mode ?? 'off';
  const gstRateBps = restaurant?.gst_rate_bps ?? 0;

  const calc = useMemo(
    () =>
      calculateBillTotals({
        lines: activeItems.map((oi) => ({
          qty: oi.qty,
          unitPricePaise: oi.price_snapshot_paise,
        })),
        discountPaise,
        gstMode: effectiveGstMode,
        gstRateBps,
        roundToNearestRupee: true,
      }),
    [activeItems, discountPaise, effectiveGstMode, gstRateBps]
  );

  const cashReceivedPaise = cashReceivedInput.trim()
    ? parseRupeesToPaise(cashReceivedInput)
    : calc.totalPaise;
  const changePaise = Math.max(0, cashReceivedPaise - calc.totalPaise);

  const splitFirstPaise = Math.min(
    calc.totalPaise,
    Math.max(0, parseRupeesToPaise(splitFirstAmountInput))
  );
  const splitSecondPaise = Math.max(0, calc.totalPaise - splitFirstPaise);

  const usesUpi = mode === 'upi' || (splitMode && splitSecondMode === 'upi');
  const upiAmountPaise = splitMode
    ? mode === 'upi'
      ? splitFirstPaise
      : splitSecondMode === 'upi'
      ? splitSecondPaise
      : 0
    : mode === 'upi'
    ? calc.totalPaise
    : 0;

  const configuredUpiId = restaurant?.upi_id?.trim() ?? '';
  const configuredPayeeName = (restaurant?.upi_payee_name || restaurant?.name || 'Dhaba Dost').trim();
  const upiValid = validateUpiId(configuredUpiId).valid;

  const upiIntent: PaymentIntent | null = useMemo(() => {
    if (!usesUpi || !upiValid || upiAmountPaise <= 0) return null;
    try {
      return localUpiQrProvider.createIntent({
        upiId: configuredUpiId,
        payeeName: configuredPayeeName,
        amountPaise: upiAmountPaise,
        note: `${order?.table_label ?? 'Bill'}`,
      });
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usesUpi, upiValid, configuredUpiId, configuredPayeeName, upiAmountPaise, order?.table_label, upiAttemptSeq]);

  // Reset manual confirmation whenever QR attempt / amount changes
  useEffect(() => {
    setUpiConfirmation(null);
  }, [upiIntent?.transactionRef]);

  const handleConfirmUpiPaid = () => {
    if (!upiIntent) return;
    const confirmation = localUpiQrProvider.confirmManual(
      upiIntent,
      currentUser?.name ?? 'Cashier'
    );
    setUpiConfirmation(confirmation);
    setError(null);
  };

  const handleCancelUpiSwitchToCash = () => {
    setUpiConfirmation(null);
    setUpiAttemptSeq((n) => n + 1);
    if (splitMode) {
      if (mode === 'upi') setMode('cash');
      if (splitSecondMode === 'upi') setSplitSecondMode('cash');
    } else {
      setMode('cash');
    }
    setError(null);
  };

  const unpaidDraftBill: Bill | null = useMemo(() => {
    if (!order || !restaurantId) return null;
    return {
      id: 'unpaid-preview',
      restaurant_id: restaurantId,
      order_id: order.id,
      bill_no: 'UNPAID',
      financial_year: '',
      table_label: order.table_label,
      order_type: order.type,
      items: activeItems.map((oi) => ({
        name: oi.name_snapshot,
        name_hi: oi.name_hi_snapshot,
        variant_label: oi.variant_label,
        qty: oi.qty,
        unit_price_paise: oi.price_snapshot_paise,
        line_total_paise: oi.qty * oi.price_snapshot_paise,
      })),
      subtotal_paise: calc.subtotalPaise,
      discount_paise: calc.discountPaise,
      discount_label:
        discountPaise > 0
          ? discountType === 'pct'
            ? `${discountInput}%`
            : formatRupees(discountPaise)
          : '',
      taxable_paise: calc.taxablePaise,
      cgst_paise: calc.cgstPaise,
      sgst_paise: calc.sgstPaise,
      gst_rate_bps: gstRateBps,
      gst_mode: effectiveGstMode,
      round_off_paise: calc.roundOffPaise,
      total_paise: calc.totalPaise,
      status: 'final',
      payments: [],
      created_by: currentUser?.name ?? 'Staff',
      created_at: new Date().toISOString(),
    };
  }, [order, restaurantId, activeItems, calc, discountPaise, discountType, discountInput, gstRateBps, effectiveGstMode, currentUser?.name]);

  const handleQuickAddCustomer = async () => {
    if (!restaurantId || !newCustName.trim()) return;
    const created = await addCustomer({
      restaurantId,
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
    });
    setSelectedCustomerId(created.id);
    setNewCustName('');
    setNewCustPhone('');
    setShowAddCustomer(false);
  };

  const handleFinalise = async () => {
    if (!restaurantId || !orderId || submitting) return;
    setError(null);

    if (isCashierOverLimit) {
      setError(
        language === 'hi'
          ? `कैशियर अधिकतम ${maxCashierDiscountPct}% छूट दे सकते हैं`
          : `Cashier can give maximum ${maxCashierDiscountPct}% discount`
      );
      return;
    }

    const usesUdhaar = mode === 'udhaar' || (splitMode && splitSecondMode === 'udhaar');
    const chosenCustomer = customers.find((c) => c.id === selectedCustomerId);
    if (usesUdhaar && !chosenCustomer) {
      setError(
        language === 'hi'
          ? 'उधार के लिए ग्राहक चुनें'
          : 'Please select a customer for Udhaar'
      );
      return;
    }

    if (!splitMode && mode === 'cash' && cashReceivedPaise < calc.totalPaise) {
      setError(
        language === 'hi'
          ? 'मिला हुआ कैश कुल बिल से कम है'
          : 'Cash received is less than bill total'
      );
      return;
    }

    if (usesUpi && upiAmountPaise > 0) {
      if (!upiValid) {
        setError(
          language === 'hi'
            ? 'पहले सेटिंग्स में सही UPI ID और नाम सेव करें (केवल मालिक)'
            : 'Owner must configure a valid UPI ID & Payee Name in Settings first'
        );
        return;
      }
      if (!upiConfirmation) {
        setError(
          language === 'hi'
            ? 'पहले "पैसा मिला" दबाकर UPI पेमेंट कन्फर्म करें'
            : 'Tap "Paisa mila" to confirm UPI payment before finalising'
        );
        return;
      }
    }

    const payments = splitMode
      ? [
          {
            mode,
            amount_paise: splitFirstPaise,
            customer_id: mode === 'udhaar' ? chosenCustomer?.id : undefined,
            customer_name: mode === 'udhaar' ? chosenCustomer?.name : undefined,
            reference_id: mode === 'upi' ? upiConfirmation?.transactionRef : undefined,
            confirmed_by: mode === 'upi' ? upiConfirmation?.confirmedBy : undefined,
            confirmed_at: mode === 'upi' ? upiConfirmation?.confirmedAt : undefined,
          },
          {
            mode: splitSecondMode,
            amount_paise: splitSecondPaise,
            customer_id: splitSecondMode === 'udhaar' ? chosenCustomer?.id : undefined,
            customer_name: splitSecondMode === 'udhaar' ? chosenCustomer?.name : undefined,
            reference_id: splitSecondMode === 'upi' ? upiConfirmation?.transactionRef : undefined,
            confirmed_by: splitSecondMode === 'upi' ? upiConfirmation?.confirmedBy : undefined,
            confirmed_at: splitSecondMode === 'upi' ? upiConfirmation?.confirmedAt : undefined,
          },
        ].filter((p) => p.amount_paise > 0)
      : [
          {
            mode,
            amount_paise: calc.totalPaise,
            customer_id: mode === 'udhaar' ? chosenCustomer?.id : undefined,
            customer_name: mode === 'udhaar' ? chosenCustomer?.name : undefined,
            reference_id: mode === 'upi' ? upiConfirmation?.transactionRef : undefined,
            confirmed_by: mode === 'upi' ? upiConfirmation?.confirmedBy : undefined,
            confirmed_at: mode === 'upi' ? upiConfirmation?.confirmedAt : undefined,
          },
        ];

    setSubmitting(true);
    try {
      const bill = await finaliseBill({
        restaurantId,
        orderId,
        discountPaise,
        discountLabel:
          discountPaise > 0
            ? discountType === 'pct'
              ? `${discountInput}%`
              : formatRupees(discountPaise)
            : '',
        payments,
        cashTenderedPaise:
          !splitMode && mode === 'cash' ? cashReceivedPaise : undefined,
        createdBy: currentUser?.name ?? 'Staff',
        gstModeOverride: effectiveGstMode,
      });
      setFinalBill(bill);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finalise bill');
    } finally {
      setSubmitting(false);
    }
  };

  // Success State after Bill Finalised
  if (finalBill) {
    const itemsSummary = finalBill.items
      .map(
        (it) =>
          `${itemLabel(it, language)} (${it.variant_label}) x${it.qty} = ${formatRupees(
            it.line_total_paise
          )}`
      )
      .join('\n');

    const whatsappUrl = buildWhatsAppBillUrl({
      restaurantName: restaurant?.name ?? 'Dhaba Dost',
      billNo: finalBill.bill_no,
      totalPaise: finalBill.total_paise,
      itemsSummary,
    });

    return (
      <div className="max-w-lg mx-auto space-y-4 py-4">
        <Card className="text-center space-y-3 py-8">
          <div className="w-16 h-16 rounded-full bg-success-soft text-success border border-success/30 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <h1 className="text-2xl font-bold text-ink">
            {language === 'hi' ? 'बिल पक्का हो गया!' : 'Bill Finalised!'}
          </h1>
          <div className="text-base font-semibold text-muted tabular-nums">
            {finalBill.bill_no} · {finalBill.table_label}
          </div>
          <div className="text-4xl font-bold text-primary tabular-nums">
            {formatRupees(finalBill.total_paise)}
          </div>
          <div className="flex justify-center flex-wrap gap-2 pt-2">
            {finalBill.payments.map((p) => (
              <Badge key={p.id} variant="success">
                {p.mode.toUpperCase()}: {formatRupees(p.amount_paise)}
              </Badge>
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-3">
          <Button variant="primary" size="lg" fullWidth onClick={() => setPrintOpen(true)}>
            <Printer className="w-5 h-5" />
            <span>{t('printReceipt', language)}</span>
          </Button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[56px] px-6 py-3.5 text-lg font-bold rounded-xl w-full bg-success text-white border border-success hover:bg-green-800 transition-colors"
          >
            <MessageCircle className="w-5 h-5" />
            <span>{t('whatsappShare', language)}</span>
          </a>
          <Button variant="secondary" size="lg" fullWidth onClick={() => navigate('/tables')}>
            <ArrowLeft className="w-5 h-5" />
            <span>{language === 'hi' ? 'टेबल पर वापस जाएं' : 'Back to Tables'}</span>
          </Button>
        </div>

        <PrintReceiptModal
          open={printOpen}
          onClose={() => setPrintOpen(false)}
          bill={finalBill}
          restaurant={restaurant}
        />
      </div>
    );
  }

  if (!order || activeItems.length === 0) {
    return (
      <div className="space-y-4">
        <Button variant="secondary" onClick={() => navigate('/tables')}>
          <ArrowLeft className="w-5 h-5" />
          <span>{t('back', language)}</span>
        </Button>
        <EmptyState
          title={
            language === 'hi' ? 'बिल के लिए कोई आइटम नहीं है' : 'No items to bill'
          }
        />
      </div>
    );
  }

  const modeTabs: { id: PaymentMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'cash', label: t('cash', language), icon: Banknote },
    { id: 'upi', label: t('upi', language), icon: QrCode },
    { id: 'card', label: t('card', language), icon: CreditCard },
    { id: 'udhaar', label: t('udhaar', language), icon: BookOpen },
  ];

  const halfRatePct = (gstRateBps / 200).toFixed(gstRateBps % 200 === 0 ? 0 : 1);

  return (
    <div className="space-y-4 pb-28">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="secondary" onClick={() => navigate(`/order/${order.id}`)}>
          <ArrowLeft className="w-5 h-5" />
          <span>{t('back', language)}</span>
        </Button>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink">
            {t('makeBill', language)} — {order.table_label}
          </h1>
          <div className="text-sm text-muted">
            {activeItems.length} {t('itemsInCart', language)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Left: Bill Breakdown */}
        <Card className="space-y-4">
          <div className="space-y-2 border-b border-border pb-3">
            {activeItems.map((oi) => (
              <div key={oi.id} className="flex justify-between gap-2 text-base">
                <div className="min-w-0">
                  <span className="font-semibold text-ink">
                    {itemLabel(
                      { name: oi.name_snapshot, name_hi: oi.name_hi_snapshot },
                      language
                    )}
                  </span>{' '}
                  <span className="text-sm text-muted">
                    ({oi.variant_label}) × {oi.qty}
                  </span>
                </div>
                <span className="font-bold tabular-nums shrink-0">
                  {formatRupees(oi.qty * oi.price_snapshot_paise)}
                </span>
              </div>
            ))}
          </div>

          {/* Discount control */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-sm font-semibold text-ink">
                {t('discount', language)}
              </label>
              <div className="inline-flex rounded-lg border border-border bg-bg p-0.5 gap-0.5">
                {(['pct', 'rs'] as const).map((dt) => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setDiscountType(dt)}
                    className={[
                      'min-h-[36px] px-3 rounded-md text-sm font-bold cursor-pointer',
                      discountType === dt ? 'bg-primary text-white' : 'text-ink',
                    ].join(' ')}
                  >
                    {dt === 'pct' ? '%' : '₹'}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              min="0"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              placeholder={discountType === 'pct' ? '0 %' : '0 ₹'}
              className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base tabular-nums"
            />
            {isCashierOverLimit && (
              <div className="text-sm font-semibold text-danger">
                {language === 'hi'
                  ? `कैशियर अधिकतम ${maxCashierDiscountPct}% छूट दे सकते हैं`
                  : `Cashier limit: max ${maxCashierDiscountPct}% discount`}
              </div>
            )}
          </div>

          {/* GST toggle for this bill */}
          <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-bg border border-border">
            <div>
              <div className="text-sm font-bold text-ink">
                GST ({(gstRateBps / 100).toFixed(gstRateBps % 100 === 0 ? 0 : 1)}%)
              </div>
              <div className="text-xs text-muted">
                {effectiveGstMode === 'off'
                  ? language === 'hi'
                    ? 'इस बिल पर GST बंद है'
                    : 'GST off for this bill'
                  : effectiveGstMode === 'exclusive'
                  ? 'Exclusive'
                  : 'Inclusive'}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setGstOverride((prev) =>
                  prev === 'off'
                    ? restaurant?.gst_mode && restaurant.gst_mode !== 'off'
                      ? restaurant.gst_mode
                      : 'exclusive'
                    : 'off'
                )
              }
              className={[
                'min-h-[44px] px-4 rounded-xl border text-sm font-bold cursor-pointer',
                effectiveGstMode !== 'off'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface text-ink border-border-strong',
              ].join(' ')}
            >
              {effectiveGstMode !== 'off'
                ? language === 'hi'
                  ? 'चालू'
                  : 'ON'
                : language === 'hi'
                ? 'बंद'
                : 'OFF'}
            </button>
          </div>

          {/* Totals */}
          <div className="space-y-1.5 pt-2 border-t border-border">
            <div className="flex justify-between text-base">
              <span className="text-muted">{t('subtotal', language)}</span>
              <span className="tabular-nums font-semibold">
                {formatRupees(calc.subtotalPaise, true)}
              </span>
            </div>
            {calc.discountPaise > 0 && (
              <div className="flex justify-between text-base text-success">
                <span>{t('discount', language)}</span>
                <span className="tabular-nums font-semibold">
                  -{formatRupees(calc.discountPaise, true)}
                </span>
              </div>
            )}
            {effectiveGstMode !== 'off' && calc.totalTaxPaise > 0 && (
              <>
                <div className="flex justify-between text-base">
                  <span className="text-muted">
                    {t('cgst', language)} ({halfRatePct}%)
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatRupees(calc.cgstPaise, true)}
                  </span>
                </div>
                <div className="flex justify-between text-base">
                  <span className="text-muted">
                    {t('sgst', language)} ({halfRatePct}%)
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatRupees(calc.sgstPaise, true)}
                  </span>
                </div>
              </>
            )}
            {calc.roundOffPaise !== 0 && (
              <div className="flex justify-between text-base">
                <span className="text-muted">{t('roundOff', language)}</span>
                <span className="tabular-nums font-semibold">
                  {calc.roundOffPaise > 0 ? '+' : ''}
                  {formatRupees(calc.roundOffPaise, true)}
                </span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-3 border-t border-border-strong">
              <span className="text-xl font-bold text-ink">{t('grandTotal', language)}</span>
              <span className="text-3xl font-bold text-primary tabular-nums">
                {formatRupees(calc.totalPaise)}
              </span>
            </div>
          </div>
        </Card>

        {/* Right: Payment Modes */}
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? 'पेमेंट का तरीका' : 'Payment Mode'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setSplitMode((s) => {
                  const next = !s;
                  if (next && !splitFirstAmountInput) {
                    setSplitFirstAmountInput(String(Math.floor(calc.totalPaise / 200)));
                  }
                  return next;
                });
              }}
              className={[
                'min-h-[40px] px-3 rounded-xl border text-xs font-bold cursor-pointer',
                splitMode
                  ? 'bg-primary-soft border-primary text-primary'
                  : 'bg-bg border-border text-ink',
              ].join(' ')}
            >
              {t('splitPayment', language)}
            </button>
          </div>

          {/* Primary payment mode tabs */}
          <div className="grid grid-cols-2 gap-2">
            {modeTabs.map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={[
                    'min-h-[56px] px-3 rounded-xl border flex items-center justify-center gap-2 font-bold text-base cursor-pointer transition-colors',
                    active
                      ? 'bg-primary text-white border-primary'
                      : 'bg-surface text-ink border-border-strong hover:bg-bg',
                  ].join(' ')}
                >
                  <Icon className="w-5 h-5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Split payment controls */}
          {splitMode && (
            <div className="p-3 rounded-xl bg-bg border border-border space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">
                    {mode.toUpperCase()} (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={splitFirstAmountInput}
                    onChange={(e) => setSplitFirstAmountInput(e.target.value)}
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface tabular-nums font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">
                    {language === 'hi' ? 'बाकी पेमेंट' : 'Second Mode'}
                  </label>
                  <select
                    value={splitSecondMode}
                    onChange={(e) => setSplitSecondMode(e.target.value as PaymentMode)}
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface font-semibold"
                  >
                    {modeTabs
                      .filter((tItem) => tItem.id !== mode)
                      .map((tItem) => (
                        <option key={tItem.id} value={tItem.id}>
                          {tItem.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <div className="text-sm font-semibold text-ink tabular-nums">
                {splitSecondMode.toUpperCase()}: {formatRupees(splitSecondPaise)}
              </div>
            </div>
          )}

          {/* Cash Calculator */}
          {!splitMode && mode === 'cash' && (
            <div className="space-y-3 p-3 rounded-xl bg-bg border border-border">
              <label className="block text-sm font-semibold text-ink">
                {t('cashReceived', language)}
              </label>
              <input
                type="number"
                min="0"
                value={cashReceivedInput}
                onChange={(e) => setCashReceivedInput(e.target.value)}
                placeholder={String(calc.totalPaise / 100)}
                className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-xl font-bold tabular-nums"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCashReceivedInput(String(calc.totalPaise / 100))}
                  className="min-h-[44px] px-3 rounded-xl border border-border-strong bg-surface text-sm font-bold cursor-pointer hover:bg-primary-soft"
                >
                  {language === 'hi' ? 'पूरा' : 'Exact'}
                </button>
                {[100, 200, 500, 2000].map((note) => (
                  <button
                    key={note}
                    type="button"
                    onClick={() => setCashReceivedInput(String(note))}
                    className="min-h-[44px] px-3 rounded-xl border border-border-strong bg-surface text-sm font-bold tabular-nums cursor-pointer hover:bg-primary-soft"
                  >
                    ₹{note}
                  </button>
                ))}
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-border">
                <span className="text-base font-semibold text-muted">
                  {t('changeToReturn', language)}
                </span>
                <span className="text-2xl font-bold text-success tabular-nums">
                  {formatRupees(changePaise)}
                </span>
              </div>
            </div>
          )}

          {/* UPI QR (via PaymentProvider) */}
          {usesUpi && (
            <div className="flex flex-col items-center gap-3 p-4 rounded-xl bg-white border border-border text-center">
              {!upiValid ? (
                <div className="w-full p-3 rounded-xl bg-warning-soft border border-warning/30 text-warning text-sm font-semibold">
                  {language === 'hi'
                    ? 'UPI ID सेट नहीं है। मालिक सेटिंग्स में जाकर UPI ID और दुकान का नाम सेव करें।'
                    : 'UPI ID not configured. Owner should save UPI ID & Payee Name in Settings.'}
                </div>
              ) : upiIntent ? (
                <>
                  <div className="p-3 bg-white border border-border rounded-xl">
                    <QRCodeSVG value={upiIntent.qrUri} size={220} level="M" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-3xl font-bold text-primary tabular-nums">
                      {formatRupees(upiIntent.amountPaise, true)}
                    </div>
                    <div className="text-base font-bold text-ink">
                      {upiIntent.payeeName}
                    </div>
                    <div className="text-sm font-semibold text-muted">
                      {upiIntent.upiId}
                    </div>
                    <div className="text-xs font-mono text-muted">
                      Ref: {upiIntent.transactionRef}
                    </div>
                  </div>

                  {/* Manual Confirmation Status / Buttons */}
                  {upiConfirmation ? (
                    <div className="w-full rounded-xl bg-success-soft border border-success/30 p-3 text-success space-y-0.5">
                      <div className="flex items-center justify-center gap-1.5 font-bold text-base">
                        <CheckCircle2 className="w-5 h-5" />
                        <span>
                          {language === 'hi' ? 'पैसा मिल गया (Confirmed)' : 'Paisa mila (Confirmed)'}
                        </span>
                      </div>
                      <div className="text-xs font-semibold">
                        {upiConfirmation.confirmedBy} •{' '}
                        {new Date(upiConfirmation.confirmedAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="success"
                      size="lg"
                      fullWidth
                      onClick={handleConfirmUpiPaid}
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      <span>{language === 'hi' ? 'पैसा मिला' : 'Paisa mila'}</span>
                    </Button>
                  )}

                  <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Button
                      variant="secondary"
                      fullWidth
                      onClick={() => setPrintUnpaidOpen(true)}
                    >
                      <Printer className="w-4 h-4" />
                      <span>
                        {language === 'hi' ? 'QR बिल प्रिंट करें' : 'Print Unpaid QR Bill'}
                      </span>
                    </Button>
                    <Button
                      variant="secondary"
                      fullWidth
                      onClick={() => setUpiAttemptSeq((n) => n + 1)}
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{language === 'hi' ? 'नया QR' : 'New QR'}</span>
                    </Button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCancelUpiSwitchToCash}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 rounded-xl border border-danger/30 bg-danger-soft text-danger text-sm font-bold w-full cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>
                      {language === 'hi'
                        ? 'रद्द करें और नकद (Cash) चुनें'
                        : 'Cancel & Switch to Cash'}
                    </span>
                  </button>
                </>
              ) : (
                <div className="text-sm text-muted">
                  {language === 'hi'
                    ? 'UPI राशि ₹0 से ज़्यादा होनी चाहिए'
                    : 'UPI amount must be greater than ₹0'}
                </div>
              )}
            </div>
          )}

          {/* Udhaar Customer Picker */}
          {(mode === 'udhaar' || (splitMode && splitSecondMode === 'udhaar')) && (
            <div className="space-y-3 p-3 rounded-xl bg-bg border border-border">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-ink">
                  {language === 'hi' ? 'ग्राहक चुनें' : 'Select Customer'}
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddCustomer((v) => !v)}
                  className="inline-flex items-center gap-1 text-sm font-bold text-primary cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{language === 'hi' ? 'नया ग्राहक' : 'New'}</span>
                </button>
              </div>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
              >
                <option value="">
                  {language === 'hi' ? '-- ग्राहक चुनें --' : '-- Choose customer --'}
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone}) — {formatRupees(c.balance_paise)}
                  </option>
                ))}
              </select>

              {showAddCustomer && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <input
                    type="text"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    placeholder={language === 'hi' ? 'ग्राहक का नाम' : 'Customer name'}
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
                  />
                  <input
                    type="tel"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    placeholder={language === 'hi' ? 'मोबाइल नंबर' : 'Phone number'}
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base tabular-nums"
                  />
                  <Button
                    variant="secondary"
                    fullWidth
                    onClick={handleQuickAddCustomer}
                    disabled={!newCustName.trim()}
                  >
                    {t('add', language)}
                  </Button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-danger-soft border border-danger/30 text-danger text-sm font-semibold flex items-start gap-2">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </Card>
      </div>

      {/* Bottom Fixed Finalise CTA */}
      <div className="fixed bottom-[64px] md:bottom-0 left-0 md:left-60 right-0 z-20 bg-surface border-t border-border p-3">
        <div className="max-w-6xl mx-auto">
          <Button
            variant="success"
            size="lg"
            fullWidth
            disabled={
              submitting ||
              isCashierOverLimit ||
              (usesUpi && upiAmountPaise > 0 && !upiConfirmation)
            }
            onClick={handleFinalise}
          >
            <CheckCircle2 className="w-6 h-6" />
            <span>
              {usesUpi && upiAmountPaise > 0 && !upiConfirmation
                ? language === 'hi'
                  ? 'पहले ऊपर "पैसा मिला" दबाएं'
                  : 'Tap "Paisa mila" first'
                : `${t('paymentDone', language)} (${formatRupees(calc.totalPaise)})`}
            </span>
          </Button>
        </div>
      </div>

      {/* Optional Unpaid Bill with UPI QR print preview */}
      <PrintReceiptModal
        open={printUnpaidOpen}
        onClose={() => setPrintUnpaidOpen(false)}
        bill={unpaidDraftBill}
        restaurant={restaurant}
        unpaidUpiQrUri={upiIntent?.qrUri}
        unpaidUpiRef={upiIntent?.transactionRef}
        unpaidUpiAmountPaise={upiIntent?.amountPaise}
      />
    </div>
  );
}
