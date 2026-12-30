import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Crown,
  LayoutGrid,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { db } from '@/lib/db';
import {
  formatUserFacingError,
  getCloudSession,
  importDhabaTemplate,
  PLANS,
  setOwnerPin,
  startDodoCheckout,
  submitManualUpiPayment,
  updateRestaurant,
} from '@/lib/dataLayer';
import { formatRupees } from '@/lib/billing';
import { APP_CONFIG, resolveSubscriptionPayee } from '@/lib/appConfig';
import { buildSupportWhatsAppUrl } from '@/lib/contact';
import { localUpiQrProvider } from '@/lib/paymentProvider';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { GstMode, PlanId } from '@/types/domain';
import { Badge, Button, Card } from '@/components/ui/Primitives';

export function OnboardingPage() {
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const currentUser = useAppStore((s) => s.currentUser);
  const language = useAppStore((s) => s.language);

  const [step, setStep] = useState(1);
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>('pro');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [showQrPay, setShowQrPay] = useState(false);
  const [utrInput, setUtrInput] = useState('');
  const [utrError, setUtrError] = useState<string | null>(null);
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [upiId, setUpiId] = useState('');
  const [gstMode, setGstMode] = useState<GstMode>('off');
  const [gstRatePct, setGstRatePct] = useState('5');
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [ownerPinInput, setOwnerPinInput] = useState('');
  const [ownerPinMsg, setOwnerPinMsg] = useState<string | null>(null);
  const [dodoBusy, setDodoBusy] = useState(false);

  const handlePayWithDodo = async () => {
    if (!restaurantId || dodoBusy || selectedPlan.pricePaise <= 0) return;
    setUtrError(null);
    setDodoBusy(true);
    try {
      const session = await getCloudSession();
      if (!session?.email) {
        setUtrError(formatUserFacingError('AUTH_REQUIRED', language));
        return;
      }
      const res = await startDodoCheckout({
        restaurantId,
        planId: selectedPlan.id,
        billingCycle,
        customerEmail: session.email,
        customerName: currentUser?.name ?? name.trim() ?? 'Dhaba Owner',
      });
      if (!res.ok) {
        setUtrError(formatUserFacingError(res.error, language));
        return;
      }
      window.location.assign(res.checkoutUrl);
    } finally {
      setDodoBusy(false);
    }
  };

  const restaurant = useLiveQuery(
    () => (restaurantId ? db.restaurants.get(restaurantId) : undefined),
    [restaurantId]
  );

  const tableCount =
    useLiveQuery(
      () => (restaurantId ? db.dining_tables.where('restaurant_id').equals(restaurantId).count() : 0),
      [restaurantId]
    ) ?? 0;

  const menuCount =
    useLiveQuery(
      () => (restaurantId ? db.menu_items.where('restaurant_id').equals(restaurantId).count() : 0),
      [restaurantId]
    ) ?? 0;

  useEffect(() => {
    if (restaurant) {
      setName(restaurant.name);
      setAddress(restaurant.address);
      setPhone(restaurant.phone);
      setUpiId(restaurant.upi_id);
      setGstMode(restaurant.gst_mode);
      setGstRatePct(String(restaurant.gst_rate_bps / 100));
    }
  }, [restaurant]);

  const selectedPlan = PLANS.find((p) => p.id === selectedPlanId) ?? PLANS[0];
  const payablePaise =
    billingCycle === 'yearly' ? selectedPlan.pricePaise * 10 : selectedPlan.pricePaise;

  const subscriptionPayee = resolveSubscriptionPayee(APP_CONFIG);

  const planPaymentIntent = useMemo(() => {
    if (selectedPlan.pricePaise <= 0 || !subscriptionPayee.available) return null;
    try {
      return localUpiQrProvider.createIntent({
        upiId: subscriptionPayee.upiId,
        payeeName: subscriptionPayee.payeeName,
        amountPaise: payablePaise,
        note: `DD ${selectedPlan.name} ${billingCycle}`,
      });
    } catch {
      return null;
    }
  }, [selectedPlan.name, selectedPlan.pricePaise, payablePaise, billingCycle, subscriptionPayee]);

  const handlePlanContinue = async () => {
    if (!restaurantId) return;
    setUtrError(null);
    if (selectedPlan.pricePaise === 0) {
      await updateRestaurant(restaurantId, { plan_id: 'free' });
      setStep(2);
      return;
    }
    if (!showQrPay) {
      setShowQrPay(true);
      return;
    }
    const cleanUtr = utrInput.trim().replace(/\s+/g, '');
    if (!/^[a-zA-Z0-9]{8,22}$/.test(cleanUtr)) {
      setUtrError(
        language === 'hi'
          ? 'सही 12 अंकों का UTR / रेफरेंस नंबर डालें।'
          : 'Enter a valid alphanumeric UTR / reference number (8-22 chars).'
      );
      return;
    }
    setSaving(true);
    try {
      const res = await submitManualUpiPayment({
        planId: selectedPlan.id,
        billingCycle,
        utr: cleanUtr,
        referenceNote: `Onboarding ${selectedPlan.id} ${billingCycle}`,
      });
      if (!res.ok) {
        setUtrError(formatUserFacingError(res.error || res.code, language));
        return;
      }
      // Never mutate plan_id on the client — admin approval activates the plan on the server.
      setPaymentSubmitted(true);
      setStep(2);
    } finally {
      setSaving(false);
    }
  };

  const handleStartFreeTrial = async () => {
    if (!restaurantId) return;
    // Never set a paid plan_id from the client — trial status is managed on the server.
    setStep(2);
  };

  const handleSaveStep2 = async () => {
    if (!restaurantId || !name.trim()) return;
    setSaving(true);
    try {
      const rateNum = Number.parseFloat(gstRatePct) || 0;
      await updateRestaurant(restaurantId, {
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        upi_id: upiId.trim(),
        gst_mode: gstMode,
        gst_rate_bps: Math.max(0, Math.round(rateNum * 100)),
      });
      setStep(3);
    } finally {
      setSaving(false);
    }
  };

  const handleImportTemplate = async () => {
    if (!restaurantId || importing) return;
    setImporting(true);
    try {
      const added = await importDhabaTemplate(restaurantId);
      setImportedCount(added);
    } finally {
      setImporting(false);
    }
  };

  const handleFinish = async () => {
    if (!restaurantId) return;
    setSaving(true);
    try {
      await updateRestaurant(restaurantId, { onboarded: true });
      navigate('/', { replace: true });
    } finally {
      setSaving(false);
    }
  };

  const steps = [
    { num: 1, label: language === 'hi' ? 'प्लान' : 'Plan', icon: Crown },
    { num: 2, label: language === 'hi' ? 'ढाबा जानकारी' : 'Details', icon: Store },
    { num: 3, label: language === 'hi' ? 'मेनू' : 'Menu', icon: UtensilsCrossed },
    { num: 4, label: language === 'hi' ? 'टेबल' : 'Tables', icon: LayoutGrid },
    { num: 5, label: language === 'hi' ? 'तैयार!' : 'Done!', icon: CheckCircle2 },
  ];

  return (
    <div className="min-h-dvh bg-bg text-ink p-4 sm:p-6">
      <div className="max-w-3xl mx-auto">
        <div className="mb-6">
          <div className="text-2xl font-bold text-primary">{t('appName', language)}</div>
          <h1 className="text-xl font-bold text-ink mt-1">
            {language === 'hi' ? 'आसान सेटअप (2 मिनट में तैयार)' : 'Quick Setup Wizard'}
          </h1>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2 mb-6">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = s.num === step;
            const done = s.num < step;
            return (
              <div
                key={s.num}
                className={[
                  'p-2 sm:p-2.5 rounded-xl border text-center flex flex-col items-center gap-1',
                  active
                    ? 'bg-primary-soft border-primary text-primary'
                    : done
                    ? 'bg-success-soft border-success/30 text-success'
                    : 'bg-surface border-border text-muted',
                ].join(' ')}
              >
                <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                <span className="text-[11px] sm:text-xs font-bold truncate max-w-full">{s.label}</span>
              </div>
            );
          })}
        </div>

        {step === 1 && (
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-ink">
                  {language === 'hi' ? '1. अपना प्लान चुनें' : '1. Choose Your Plan'}
                </h2>
                <p className="text-sm text-muted">
                  {language === 'hi'
                    ? 'आगे बढ़ने से पहले प्लान चुनें — या 14 दिन का फ्री ट्रायल लें।'
                    : 'Pick a plan to continue setup — or start with a 14-day free trial.'}
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-border bg-bg p-1 gap-1">
                {(['monthly', 'yearly'] as const).map((cycle) => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBillingCycle(cycle)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                      billingCycle === cycle ? 'bg-primary text-white' : 'text-ink'
                    }`}
                  >
                    {cycle === 'monthly'
                      ? language === 'hi'
                        ? 'मासिक'
                        : 'Monthly'
                      : language === 'hi'
                      ? 'सालाना (2 माह फ्री)'
                      : 'Yearly (2 mo free)'}
                  </button>
                ))}
              </div>
            </div>

            {!showQrPay ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PLANS.map((plan) => {
                  const active = selectedPlanId === plan.id;
                  const price =
                    billingCycle === 'yearly' ? plan.pricePaise * 10 : plan.pricePaise;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`text-left p-4 rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? 'border-2 border-primary bg-primary-soft/50'
                          : 'border-border bg-surface hover:border-border-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink text-base">{plan.name}</span>
                        {plan.id === 'pro' && (
                          <Badge variant="primary">{language === 'hi' ? 'लोकप्रिय' : 'Popular'}</Badge>
                        )}
                      </div>
                      <div className="text-2xl font-bold text-primary tabular-nums mt-1">
                        {formatRupees(price)}
                        <span className="text-xs font-medium text-muted">
                          /{billingCycle === 'yearly' ? (language === 'hi' ? 'साल' : 'yr') : language === 'hi' ? 'माह' : 'mo'}
                        </span>
                      </div>
                      <ul className="mt-2.5 space-y-1 text-xs text-ink">
                        {plan.features.slice(0, 3).map((f) => (
                          <li key={f} className="flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-success shrink-0" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
            ) : !subscriptionPayee.available ? (
              <div className="rounded-xl border border-warning/40 bg-warning-soft/50 p-4 space-y-3 text-center">
                <p className="text-sm font-bold text-ink">
                  {language === 'hi'
                    ? 'पेमेंट उपलब्ध नहीं है, WhatsApp पर सहायता से संपर्क करें'
                    : 'Payment is not available, contact support on WhatsApp'}
                </p>
                <a
                  href={buildSupportWhatsAppUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-success px-4 text-sm font-bold text-white"
                >
                  <span>{language === 'hi' ? 'WhatsApp सहायता' : 'WhatsApp Support'}</span>
                </a>
              </div>
            ) : (
              planPaymentIntent && (
                <div className="rounded-xl border border-primary/40 bg-bg p-4 space-y-3 text-center">
                  <div className="font-bold text-ink">
                    {selectedPlan.name} ({billingCycle}) —{' '}
                    <span className="text-primary tabular-nums">
                      {formatRupees(planPaymentIntent.amountPaise, true)}
                    </span>
                  </div>
                  <div className="inline-flex rounded-xl border border-border bg-white p-3">
                    <QRCodeSVG value={planPaymentIntent.qrUri} size={172} level="M" />
                  </div>
                  <div className="text-xs font-semibold text-muted">
                    {planPaymentIntent.payeeName} · {planPaymentIntent.upiId}
                  </div>
                  <div className="text-xs font-mono text-muted">
                    Ref: {planPaymentIntent.transactionRef}
                  </div>
                  <input
                    type="text"
                    value={utrInput}
                    onChange={(e) => {
                      setUtrInput(e.target.value);
                      setUtrError(null);
                    }}
                    placeholder={
                      language === 'hi'
                        ? '12 अंकों का UTR / रेफरेंस नंबर'
                        : 'Enter 12-digit UTR / Reference Number'
                    }
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface font-mono text-base"
                  />
                  {utrError && (
                    <div className="text-xs font-semibold text-danger">{utrError}</div>
                  )}
                  <p className="text-xs text-muted">
                    {language === 'hi'
                      ? 'UTR सबमिट करने के बाद स्टेटस "Verification pending" रहेगा।'
                      : 'After submitting UTR, status remains "Verification pending" until verified.'}
                  </p>
                  {APP_CONFIG.enableDodo && (
                    <div className="border-t border-border pt-3 space-y-2">
                      <Button
                        variant="secondary"
                        size="md"
                        fullWidth
                        disabled={dodoBusy}
                        onClick={() => void handlePayWithDodo()}
                      >
                        <span>
                          {dodoBusy
                            ? language === 'hi'
                              ? 'Dodo खुल रहा है...'
                              : 'Opening Dodo...'
                            : language === 'hi'
                              ? 'Dodo से पेमेंट करें (TEST MODE)'
                              : 'Pay with Dodo (TEST MODE)'}
                        </span>
                      </Button>
                      <div className="text-[11px] font-semibold text-warning">
                        TEST MODE — real card charges are disabled until go-live.
                      </div>
                    </div>
                  )}
                </div>
              )
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
              {showQrPay ? (
                <Button variant="secondary" onClick={() => setShowQrPay(false)}>
                  <ArrowLeft className="w-4 h-4" />
                  <span>{language === 'hi' ? 'प्लान बदलें' : 'Change Plan'}</span>
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => void handleStartFreeTrial()}>
                  <span>
                    {language === 'hi' ? '14 दिन फ्री ट्रायल लें' : 'Start 14-Day Free Trial'}
                  </span>
                </Button>
              )}

              <Button variant="primary" size="lg" onClick={() => void handlePlanContinue()}>
                <span>
                  {selectedPlan.pricePaise === 0
                    ? language === 'hi'
                      ? 'आगे बढ़ें'
                      : 'Continue Free'
                    : showQrPay
                    ? language === 'hi'
                      ? 'UTR सबमिट करें और आगे बढ़ें'
                      : 'Submit UTR & Continue'
                    : language === 'hi'
                    ? 'UPI QR से पे करें'
                    : 'Pay via UPI QR'}
                </span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}

        {step === 2 && (
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? '2. अपने ढाबे की जानकारी भरें' : '2. Dhaba Details & GST'}
            </h2>
            {paymentSubmitted && (
              <div className="p-3 rounded-xl bg-warning-soft border border-warning/30 text-warning text-xs font-semibold">
                {language === 'hi'
                  ? 'पेमेंट UTR सबमिट हो गया (Verification pending) — अब सेटअप पूरा करें।'
                  : 'Payment UTR submitted (Verification pending) — complete your setup below.'}
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-ink mb-1">
                {language === 'hi' ? 'ढाबा / रेस्टोरेंट का नाम *' : 'Dhaba / Restaurant Name *'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
                placeholder="Shree Shyam Dhaba"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-ink mb-1">
                {language === 'hi' ? 'पता' : 'Address'}
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
                placeholder="NH-48, Highway Chowk"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-ink mb-1">
                  {language === 'hi' ? 'मोबाइल नंबर' : 'Phone'}
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base tabular-nums"
                  placeholder="9876543210"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-ink mb-1">
                  {language === 'hi' ? 'UPI ID (QR के लिए)' : 'UPI ID (for QR)'}
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
                  placeholder="dhaba@upi"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-ink mb-1">
                  {language === 'hi' ? 'GST मोड' : 'GST Mode'}
                </label>
                <select
                  value={gstMode}
                  onChange={(e) => setGstMode(e.target.value as GstMode)}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base"
                >
                  <option value="off">{language === 'hi' ? 'बंद (No GST)' : 'Off (No GST)'}</option>
                  <option value="exclusive">Exclusive (bill + GST)</option>
                  <option value="inclusive">Inclusive (GST included)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-ink mb-1">
                  {language === 'hi' ? 'GST दर (%)' : 'GST Rate (%)'}
                </label>
                <input
                  type="number"
                  min="0"
                  max="28"
                  step="0.5"
                  value={gstRatePct}
                  onChange={(e) => setGstRatePct(e.target.value)}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base tabular-nums"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-between gap-2">
              <Button variant="secondary" onClick={() => setStep(1)}>
                <ArrowLeft className="w-4 h-4" />
                <span>{t('back', language)}</span>
              </Button>
              <Button variant="primary" size="lg" onClick={handleSaveStep2} disabled={!name.trim() || saving}>
                <span>{t('next', language)}</span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}

        {step === 3 && (
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? '3. मेनू लोड करें' : '3. Import Menu Template'}
            </h2>
            <p className="text-base text-muted">
              {language === 'hi'
                ? 'एक टैप में नॉर्थ इंडियन ढाबा मेनू (दाल, पनीर, रोटी, चाय आदि) जोड़ें। आप बाद में दाम बदल सकते हैं।'
                : 'Import a ready North Indian Dhaba menu (Dal, Paneer, Roti, Chai, etc.) in one tap. You can edit prices later.'}
            </p>

            <div className="p-4 rounded-xl bg-bg border border-border flex items-center justify-between gap-3">
              <div>
                <div className="font-bold text-ink">
                  {language === 'hi' ? 'अभी मेनू में आइटम' : 'Current menu items'}
                </div>
                <div className="text-2xl font-bold text-primary tabular-nums">{menuCount}</div>
              </div>
              <Badge variant={menuCount > 0 ? 'success' : 'warning'}>
                {menuCount > 0
                  ? language === 'hi'
                    ? 'तैयार'
                    : 'Ready'
                  : language === 'hi'
                  ? 'खाली'
                  : 'Empty'}
              </Badge>
            </div>

            {importedCount !== null && (
              <div className="p-3 rounded-xl bg-success-soft border border-success/30 text-success font-semibold text-sm">
                {language === 'hi'
                  ? `${importedCount} नए आइटम मेनू में जुड़ गए!`
                  : `Imported ${importedCount} new items!`}
              </div>
            )}

            <Button variant="success" size="lg" fullWidth onClick={handleImportTemplate} disabled={importing}>
              <UtensilsCrossed className="w-5 h-5" />
              <span>
                {importing
                  ? t('loading', language)
                  : language === 'hi'
                  ? 'नॉर्थ इंडियन ढाबा मेनू जोड़ें'
                  : 'Import North Indian Menu Template'}
              </span>
            </Button>

            <div className="pt-2 flex justify-between gap-2">
              <Button variant="secondary" onClick={() => setStep(2)}>
                <ArrowLeft className="w-4 h-4" />
                <span>{t('back', language)}</span>
              </Button>
              <Button variant="primary" size="lg" onClick={() => setStep(4)}>
                <span>{t('next', language)}</span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}

        {step === 4 && (
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? '4. टेबल की जाँच करें' : '4. Quick Table Check'}
            </h2>
            <p className="text-base text-muted">
              {language === 'hi'
                ? 'आपके पास पहले से तैयार टेबल हैं। आप टेबल पेज से और टेबल जोड़ सकते हैं।'
                : 'Your dining tables are ready. You can add or edit tables anytime from the Tables page.'}
            </p>
            <div className="p-5 rounded-xl bg-bg border border-border text-center">
              <div className="text-sm font-semibold text-muted">
                {language === 'hi' ? 'कुल टेबल' : 'Total Tables'}
              </div>
              <div className="text-4xl font-bold text-primary tabular-nums mt-1">{tableCount}</div>
            </div>
            <div className="pt-2 flex justify-between gap-2">
              <Button variant="secondary" onClick={() => setStep(3)}>
                <ArrowLeft className="w-4 h-4" />
                <span>{t('back', language)}</span>
              </Button>
              <Button variant="primary" size="lg" onClick={() => setStep(5)}>
                <span>{t('next', language)}</span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}

        {step === 5 && (
          <Card className="text-center space-y-4 py-8">
            <div className="w-16 h-16 rounded-full bg-success-soft text-success border border-success/30 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h2 className="text-2xl font-bold text-ink">
              {language === 'hi' ? 'सब तैयार है!' : "You're All Set!"}
            </h2>
            <p className="text-base text-muted max-w-md mx-auto">
              {language === 'hi'
                ? 'अब आप तुरंत ऑर्डर लेना, KOT भेजना और बिल बनाना शुरू कर सकते हैं।'
                : 'You can now take orders, send KOTs to the kitchen, and generate bills.'}
            </p>
            {restaurantId && currentUser && (
              <div className="mx-auto max-w-xs rounded-xl border border-border bg-bg p-4 text-left space-y-2">
                <label className="block text-xs font-bold text-ink">
                  {language === 'hi'
                    ? 'अपना 4-अंक Owner PIN सेट / बदलें'
                    : 'Set or Update Your 4-digit Owner PIN'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={ownerPinInput}
                    onChange={(e) => {
                      setOwnerPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                      setOwnerPinMsg(null);
                    }}
                    placeholder="••••"
                    className="min-h-[44px] w-full rounded-xl border border-border-strong bg-white px-3 text-center text-lg font-bold tracking-widest tabular-nums"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={ownerPinInput.length !== 4}
                    onClick={async () => {
                      const res = await setOwnerPin({
                        restaurantId,
                        userId: currentUser.id,
                        newPin: ownerPinInput,
                      });
                      if (!res.ok) {
                        setOwnerPinMsg(formatUserFacingError(res.code || res.error, language));
                        return;
                      }
                      setOwnerPinInput('');
                      setOwnerPinMsg(
                        language === 'hi' ? 'Owner PIN सेव हो गया।' : 'Owner PIN saved.'
                      );
                    }}
                  >
                    {t('save', language)}
                  </Button>
                </div>
                {ownerPinMsg && (
                  <p className="text-xs font-semibold text-success">{ownerPinMsg}</p>
                )}
              </div>
            )}
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <Button variant="secondary" onClick={() => setStep(4)}>
                <ArrowLeft className="w-4 h-4" />
                <span>{t('back', language)}</span>
              </Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  if (restaurantId) {
                    await updateRestaurant(restaurantId, { onboarded: true });
                  }
                  navigate('/more?tab=settings');
                }}
              >
                <span>{language === 'hi' ? 'स्टाफ रोल व PIN जोड़ें' : 'Assign Staff Roles & PINs'}</span>
              </Button>
              <Button variant="primary" size="lg" onClick={handleFinish} disabled={saving}>
                <span>{language === 'hi' ? 'होम पर जाएं' : 'Go to Home'}</span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
