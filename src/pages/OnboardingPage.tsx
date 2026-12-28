import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Store, UtensilsCrossed, LayoutGrid, ArrowRight, ArrowLeft } from 'lucide-react';
import { db } from '@/lib/db';
import { importDhabaTemplate, updateRestaurant } from '@/lib/dataLayer';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { GstMode } from '@/types/domain';
import { Badge, Button, Card } from '@/components/ui/Primitives';

export function OnboardingPage() {
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const language = useAppStore((s) => s.language);

  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [upiId, setUpiId] = useState('');
  const [gstMode, setGstMode] = useState<GstMode>('off');
  const [gstRatePct, setGstRatePct] = useState('5');
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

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

  const handleSaveStep1 = async () => {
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
      setStep(2);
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
    { num: 1, label: language === 'hi' ? 'ढाबा जानकारी' : 'Dhaba Details', icon: Store },
    { num: 2, label: language === 'hi' ? 'मेनू' : 'Menu', icon: UtensilsCrossed },
    { num: 3, label: language === 'hi' ? 'टेबल' : 'Tables', icon: LayoutGrid },
    { num: 4, label: language === 'hi' ? 'तैयार!' : 'Done!', icon: CheckCircle2 },
  ];

  return (
    <div className="min-h-dvh bg-bg text-ink p-4 sm:p-6">
      <div className="max-w-2xl mx-auto">
        <div className="mb-6">
          <div className="text-2xl font-bold text-primary">{t('appName', language)}</div>
          <h1 className="text-xl font-bold text-ink mt-1">
            {language === 'hi' ? 'आसान सेटअप (2 मिनट में तैयार)' : 'Quick Setup Wizard'}
          </h1>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-4 gap-2 mb-6">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = s.num === step;
            const done = s.num < step;
            return (
              <div
                key={s.num}
                className={[
                  'p-2.5 rounded-xl border text-center flex flex-col items-center gap-1',
                  active
                    ? 'bg-primary-soft border-primary text-primary'
                    : done
                    ? 'bg-success-soft border-success/30 text-success'
                    : 'bg-surface border-border text-muted',
                ].join(' ')}
              >
                <Icon className="w-5 h-5" />
                <span className="text-xs font-bold truncate max-w-full">{s.label}</span>
              </div>
            );
          })}
        </div>

        {step === 1 && (
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? '1. अपने ढाबे की जानकारी भरें' : '1. Dhaba Details & GST'}
            </h2>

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

            <div className="pt-2 flex justify-end">
              <Button variant="primary" size="lg" onClick={handleSaveStep1} disabled={!name.trim() || saving}>
                <span>{t('next', language)}</span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}

        {step === 2 && (
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? '2. मेनू लोड करें' : '2. Import Menu Template'}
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
              <Button variant="secondary" onClick={() => setStep(1)}>
                <ArrowLeft className="w-4 h-4" />
                <span>{t('back', language)}</span>
              </Button>
              <Button variant="primary" size="lg" onClick={() => setStep(3)}>
                <span>{t('next', language)}</span>
                <ArrowRight className="w-5 h-5" />
              </Button>
            </div>
          </Card>
        )}

        {step === 3 && (
          <Card className="space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {language === 'hi' ? '3. टेबल की जाँच करें' : '3. Quick Table Check'}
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
            <div className="pt-2 flex justify-center gap-3">
              <Button variant="secondary" onClick={() => setStep(3)}>
                <ArrowLeft className="w-4 h-4" />
                <span>{t('back', language)}</span>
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
