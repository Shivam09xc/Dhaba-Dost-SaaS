import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  CheckCircle2,
  Delete,
  Languages,
  Mail,
  ShieldCheck,
  UtensilsCrossed,
} from 'lucide-react';
import { db } from '@/lib/db';
import { isDemoModeEnabled } from '@/lib/seed';
import {
  bootstrapOwnerRestaurant,
  formatUserFacingError,
  getCloudSession,
  onCloudAuthChange,
  saveFirstLoginLead,
  sendEmailOtp,
  signInWithGoogle,
  verifyEmailOtp,
  verifyStaffPin,
} from '@/lib/dataLayer';
import { t, type TranslationKey } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { Role } from '@/types/domain';
import { Badge, Button, Card } from '@/components/ui/Primitives';

const ROLE_LABEL: Record<Role, TranslationKey> = {
  owner: 'roleOwner',
  cashier: 'roleCashier',
  waiter: 'roleWaiter',
  kitchen: 'roleKitchen',
};

const ROLE_BADGE: Record<Role, 'primary' | 'success' | 'warning' | 'neutral'> = {
  owner: 'primary',
  cashier: 'success',
  waiter: 'warning',
  kitchen: 'neutral',
};

export function LoginPage() {
  const navigate = useNavigate();
  const restaurantId = useAppStore((s) => s.restaurantId);
  const language = useAppStore((s) => s.language);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);
  const setCurrentUser = useAppStore((s) => s.setCurrentUser);
  const setRestaurantId = useAppStore((s) => s.setRestaurantId);

  const [loginTab, setLoginTab] = useState<'pin' | 'owner'>('pin');

  // Shared-device Staff PIN state
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Owner Google / Email OTP state
  const [authEmail, setAuthEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [authMsg, setAuthMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // First-login profile completion state (persisted in sessionStorage so clicking Privacy Policy never wipes input)
  const PROFILE_DRAFT_KEY = 'dd_profile_draft';
  const loadDraft = () => {
    try {
      const raw = sessionStorage.getItem(PROFILE_DRAFT_KEY);
      return raw ? (JSON.parse(raw) as { name?: string; phone?: string; dhaba?: string; city?: string; consent?: boolean }) : {};
    } catch {
      return {};
    }
  };
  const initialDraft = loadDraft();

  const [profileOpen, setProfileOpen] = useState(false);
  const [verifiedUser, setVerifiedUser] = useState<{ id: string; email: string; source: 'google' | 'email_otp' } | null>(null);
  const [profName, setProfName] = useState(initialDraft.name ?? '');
  const [profPhone, setProfPhone] = useState(initialDraft.phone ?? '');
  const [profDhaba, setProfDhaba] = useState(initialDraft.dhaba ?? '');
  const [profCity, setProfCity] = useState(initialDraft.city ?? '');
  const [profPin, setProfPin] = useState('');
  const [profPinConfirm, setProfPinConfirm] = useState('');
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(Boolean(initialDraft.consent));

  useEffect(() => {
    try {
      sessionStorage.setItem(
        PROFILE_DRAFT_KEY,
        JSON.stringify({
          name: profName,
          phone: profPhone,
          dhaba: profDhaba,
          city: profCity,
          consent: privacyAccepted,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [profName, profPhone, profDhaba, profCity, privacyAccepted]);

  const restaurant = useLiveQuery(
    () => (restaurantId ? db.restaurants.get(restaurantId) : undefined),
    [restaurantId]
  );

  const staff =
    useLiveQuery(
      () =>
        restaurantId
          ? db.users
              .where('restaurant_id')
              .equals(restaurantId)
              .filter((u) => u.active)
              .toArray()
          : [],
      [restaurantId]
    ) ?? [];

  useEffect(() => {
    if (!selectedStaffId && staff.length > 0) {
      setSelectedStaffId(staff[0].id);
    }
    // Fresh real-mode setup has zero staff users — guide user straight to Owner Login
    if (staff.length === 0 && !profileOpen) {
      setLoginTab('owner');
    }
  }, [staff, selectedStaffId, profileOpen]);

  // Detect returning Google OAuth (or existing Supabase Auth) session automatically
  // and open the First-Login Profile Setup screen instead of dumping back to Staff PIN.
  useEffect(() => {
    let active = true;

    const handleCloudSession = (
      sess: { email: string; userId: string; name?: string; provider?: string } | null
    ) => {
      if (!active || !sess || !sess.userId) return;
      const source: 'google' | 'email_otp' =
        sess.provider === 'google' ? 'google' : 'email_otp';
      setVerifiedUser({ id: sess.userId, email: sess.email, source });
      if (sess.name) {
        setProfName((prev) => prev || sess.name || '');
      }
      setLoginTab('owner');
      setProfileOpen(true);
    };

    void getCloudSession().then(handleCloudSession);
    const unsubscribe = onCloudAuthChange(handleCloudSession);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const selectedStaff = staff.find((s) => s.id === selectedStaffId) ?? null;

  const handleDigit = (digit: string) => {
    if (pin.length >= 4 || submitting) return;
    setError(null);
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleBackspace = () => {
    setError(null);
    setPin((p) => p.slice(0, -1));
  };

  const handleClear = () => {
    setError(null);
    setPin('');
  };

  const submitPin = async (pinValue: string) => {
    if (!selectedStaffId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await verifyStaffPin(selectedStaffId, pinValue);
      if (res.ok) {
        setCurrentUser({
          id: res.user.id,
          name: res.user.name,
          role: res.user.role,
        });
        if (res.user.role === 'kitchen') {
          navigate('/kitchen', { replace: true });
        } else {
          navigate('/', { replace: true });
        }
      } else {
        setPin('');
        if (res.reason === 'locked') {
          setError(t('accountLocked', language));
        } else {
          setError(t('wrongPin', language));
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthMsg(null);
    setAuthBusy(true);
    const res = await signInWithGoogle('/login');
    setAuthBusy(false);
    if (!res.ok) {
      setAuthMsg({ type: 'error', text: res.error });
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    if (!authEmail.trim().includes('@')) {
      setAuthMsg({
        type: 'error',
        text: language === 'hi' ? 'सही ईमेल पता डालें।' : 'Please enter a valid email address.',
      });
      return;
    }
    setAuthBusy(true);
    const res = await sendEmailOtp(authEmail);
    setAuthBusy(false);
    if (res.ok) {
      setOtpSent(true);
      setAuthMsg({
        type: 'success',
        text:
          language === 'hi'
            ? 'आपके ईमेल पर 6 अंकों का OTP भेजा गया है।'
            : '6-digit OTP sent to your email.',
      });
    } else {
      setAuthMsg({ type: 'error', text: res.error });
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    setAuthBusy(true);
    const res = await verifyEmailOtp(authEmail, otpCode);
    setAuthBusy(false);
    if (!res.ok) {
      setAuthMsg({ type: 'error', text: res.error });
      return;
    }
    setVerifiedUser({ id: res.userId, email: res.email, source: 'email_otp' });
    setProfileOpen(true);
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    setRestoreFailed(false);
    if (!verifiedUser) return;
    if (!privacyAccepted) {
      setAuthMsg({
        type: 'error',
        text:
          language === 'hi'
            ? 'आगे बढ़ने के लिए गोपनीयता नीति से सहमत हों।'
            : 'Please accept the Privacy Policy to continue.',
      });
      return;
    }
    if (!/^\d{4}$/.test(profPin)) {
      setAuthMsg({
        type: 'error',
        text: formatUserFacingError('INVALID_PIN', language),
      });
      return;
    }
    if (profPin !== profPinConfirm) {
      setAuthMsg({
        type: 'error',
        text:
          language === 'hi'
            ? 'दोनों PIN मेल नहीं खाते।'
            : 'PIN and Confirm PIN do not match.',
      });
      return;
    }
    setAuthBusy(true);
    const res = await saveFirstLoginLead({
      authUserId: verifiedUser.id,
      email: verifiedUser.email,
      name: profName,
      phone: profPhone,
      dhabaName: profDhaba,
      city: profCity,
      source: verifiedUser.source,
      privacyAccepted,
    });
    if (!res.ok) {
      setAuthBusy(false);
      setAuthMsg({
        type: 'error',
        text: formatUserFacingError(res.error, language),
      });
      return;
    }

    const boot = await bootstrapOwnerRestaurant({
      authUserId: verifiedUser.id,
      dhabaName: profDhaba.trim() || 'My Dhaba',
      ownerName: profName.trim() || verifiedUser.email,
      phone: profPhone.trim(),
      address: profCity.trim(),
      pin: profPin,
    });
    setAuthBusy(false);
    if (!boot.ok) {
      if (boot.code === 'RESTORE_FAILED') {
        setRestoreFailed(true);
      }
      setAuthMsg({
        type: 'error',
        text: formatUserFacingError(boot.code || boot.error, language),
      });
      return;
    }

    setRestaurantId(boot.restaurantId);
    try {
      sessionStorage.removeItem(PROFILE_DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
    setCurrentUser({
      id: boot.ownerId,
      name: profName.trim() || verifiedUser.email,
      role: 'owner',
    });
    navigate(boot.mode === 'existing' ? '/' : '/onboarding', { replace: true });
  };

  return (
    <div className="min-h-dvh bg-bg text-ink flex flex-col">
      {/* Minimal top bar */}
      <header className="px-4 py-3 flex items-center justify-between border-b border-border bg-surface">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <div>
            <div className="text-lg font-bold leading-tight text-ink">
              {t('appName', language)}
            </div>
            <div className="text-xs text-muted">
              {restaurant?.name ?? t('tagline', language)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/pricing"
            className="hidden sm:inline-flex items-center min-h-[44px] px-3 rounded-xl border border-border bg-surface text-sm font-bold text-primary hover:bg-bg"
          >
            {language === 'hi' ? 'प्लान व कीमत' : 'Plans'}
          </Link>
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-xl border border-border bg-surface text-sm font-bold text-ink hover:bg-bg cursor-pointer"
          >
            <Languages className="w-4 h-4 text-primary" />
            <span>{language === 'hi' ? 'English' : 'हिंदी'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
        {/* Login Mode Tabs */}
        <div className="mx-auto max-w-md grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1">
          <button
            type="button"
            onClick={() => setLoginTab('pin')}
            className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer transition-colors ${
              loginTab === 'pin' ? 'bg-primary text-white' : 'text-ink hover:bg-bg'
            }`}
          >
            {t('staffPinTab', language)}
          </button>
          <button
            type="button"
            onClick={() => setLoginTab('owner')}
            className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer transition-colors ${
              loginTab === 'owner' ? 'bg-primary text-white' : 'text-ink hover:bg-bg'
            }`}
          >
            {t('ownerCloudTab', language)}
          </button>
        </div>

        {/* Owner Login: Google + Email OTP */}
        {loginTab === 'owner' && !profileOpen && (
          <div className="mx-auto max-w-md space-y-4">
            <Card className="space-y-4">
              <div className="text-center space-y-1">
                <h1 className="text-xl font-bold text-ink">{t('ownerCloudTab', language)}</h1>
                <p className="text-sm text-muted">
                  {language === 'hi'
                    ? 'मल्टी-डिवाइस सिंक और सब्सक्रिप्शन के लिए लॉगिन करें।'
                    : 'Sign in for multi-device cloud sync & subscription access.'}
                </p>
              </div>

              <Button
                variant="primary"
                size="lg"
                fullWidth
                disabled={authBusy}
                onClick={() => void handleGoogleLogin()}
              >
                <ShieldCheck className="w-5 h-5" />
                <span>{t('continueWithGoogle', language)}</span>
              </Button>

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-border" />
                <span className="px-3 text-xs font-semibold uppercase text-muted">
                  {t('emailOtpLogin', language)}
                </span>
                <div className="flex-1 border-t border-border" />
              </div>

              {!otpSent ? (
                <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-3">
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="owner@dhaba.com"
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-base focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <Button variant="secondary" size="lg" fullWidth disabled={authBusy} type="submit">
                    <Mail className="w-5 h-5 text-primary" />
                    <span>{t('sendOtp', language)}</span>
                  </Button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-3">
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="6-digit OTP"
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong bg-surface text-center text-xl font-bold tracking-widest tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <Button variant="success" size="lg" fullWidth disabled={authBusy} type="submit">
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{t('verifyOtp', language)}</span>
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode('');
                    }}
                    className="w-full text-xs font-semibold text-muted underline cursor-pointer"
                  >
                    {language === 'hi' ? 'ईमेल बदलें' : 'Change email'}
                  </button>
                </form>
              )}

              {authMsg && (
                <div
                  className={`flex items-start gap-2 p-3 rounded-xl border text-sm font-semibold ${
                    authMsg.type === 'error'
                      ? 'bg-danger-soft border-danger/30 text-danger'
                      : 'bg-success-soft border-success/30 text-success'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authMsg.text}</span>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* First-Login Profile Completion */}
        {loginTab === 'owner' && profileOpen && verifiedUser && (
          <div className="mx-auto max-w-md">
            <Card>
              <form onSubmit={(e) => void handleCompleteProfile(e)} className="space-y-3">
                <h1 className="text-xl font-bold text-ink">{t('completeProfile', language)}</h1>
                <p className="text-xs text-muted">{verifiedUser.email}</p>

                <input
                  type="text"
                  required
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  placeholder={language === 'hi' ? 'आपका नाम' : 'Full name'}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong text-base"
                />
                <input
                  type="tel"
                  required
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  placeholder={language === 'hi' ? 'मोबाइल नंबर' : 'Phone number'}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong text-base tabular-nums"
                />
                <input
                  type="text"
                  required
                  value={profDhaba}
                  onChange={(e) => setProfDhaba(e.target.value)}
                  placeholder={language === 'hi' ? 'ढाबे का नाम' : 'Dhaba / Restaurant name'}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong text-base"
                />
                <input
                  type="text"
                  required
                  value={profCity}
                  onChange={(e) => setProfCity(e.target.value)}
                  placeholder={language === 'hi' ? 'शहर' : 'City'}
                  className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong text-base"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={profPin}
                    onChange={(e) => setProfPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder={language === 'hi' ? '4-अंक Owner PIN' : '4-digit Owner PIN'}
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong text-base tabular-nums"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={profPinConfirm}
                    onChange={(e) => setProfPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder={language === 'hi' ? 'PIN दोबारा लिखें' : 'Confirm PIN'}
                    className="w-full min-h-[48px] px-3 rounded-xl border border-border-strong text-base tabular-nums"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-sm text-ink cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={privacyAccepted}
                    onChange={(e) => setPrivacyAccepted(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-[#C2410C]"
                  />
                  <span>
                    {t('privacyConsent', language)}{' '}
                    <Link to="/privacy" className="font-bold text-primary underline">
                      Privacy Policy
                    </Link>
                  </span>
                </label>

                {authMsg && (
                  <div className="p-3 rounded-xl bg-danger-soft border border-danger/30 text-danger text-sm font-semibold space-y-2">
                    <div>{authMsg.text}</div>
                    {restoreFailed && (
                      <Button
                        variant="secondary"
                        size="md"
                        fullWidth
                        disabled={authBusy}
                        type="submit"
                      >
                        {language === 'hi' ? 'दोबारा रीस्टोर करें' : 'Retry Restore'}
                      </Button>
                    )}
                  </div>
                )}

                <Button variant="primary" size="lg" fullWidth disabled={authBusy} type="submit">
                  {t('save', language)}
                </Button>
              </form>
            </Card>
          </div>
        )}

        {/* Shared Device Staff PIN Login */}
        {loginTab === 'pin' && (
          <div className="flex flex-col md:flex-row gap-6 items-start justify-center">
            <section className="w-full md:flex-1">
              <h1 className="text-xl font-bold text-ink mb-3">
                {t('selectStaff', language)}
              </h1>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {staff.map((member) => {
                  const active = member.id === selectedStaffId;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => {
                        setSelectedStaffId(member.id);
                        setPin('');
                        setError(null);
                      }}
                      className={[
                        'text-left p-4 rounded-xl border min-h-[72px] cursor-pointer transition-colors flex items-center justify-between gap-3',
                        active
                          ? 'bg-primary-soft border-primary ring-2 ring-primary/20'
                          : 'bg-surface border-border hover:border-border-strong',
                      ].join(' ')}
                    >
                      <div className="min-w-0">
                        <div className="text-base font-bold text-ink truncate">
                          {member.name}
                        </div>
                        <div className="mt-1">
                          <Badge variant={ROLE_BADGE[member.role]}>
                            {t(ROLE_LABEL[member.role], language)}
                          </Badge>
                        </div>
                      </div>
                      {active && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-primary shrink-0">
                          <ShieldCheck className="w-4 h-4" />
                          <span>{language === 'hi' ? 'चुना' : 'Selected'}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {isDemoModeEnabled() && (
                <Card className="mt-4 bg-bg/80">
                  <p className="text-sm font-semibold text-muted">
                    {language === 'hi' ? 'डेमो PIN:' : 'Demo PINs:'}{' '}
                    <span className="text-ink tabular-nums">
                      Owner 1234 · Cashier 2222 · Waiter 3333 · Kitchen 4444
                    </span>
                  </p>
                </Card>
              )}
            </section>

            <section className="w-full md:w-80 shrink-0">
              <Card>
                <div className="text-center mb-4">
                  <div className="text-sm font-semibold text-muted">
                    {selectedStaff ? selectedStaff.name : t('selectStaff', language)}
                  </div>
                  <div className="text-lg font-bold text-ink mt-0.5">
                    {t('enterPin', language)}
                  </div>

                  <div className="flex items-center justify-center gap-4 mt-4">
                    {[0, 1, 2, 3].map((idx) => (
                      <div
                        key={idx}
                        className={[
                          'w-4 h-4 rounded-full border-2 transition-colors',
                          idx < pin.length
                            ? 'bg-primary border-primary'
                            : 'bg-bg border-border-strong',
                        ].join(' ')}
                      />
                    ))}
                  </div>
                </div>

                {error && (
                  <div className="mb-3 flex items-start gap-2 p-3 rounded-xl bg-danger-soft border border-danger/30 text-danger text-sm font-semibold">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <button
                      key={digit}
                      type="button"
                      onClick={() => handleDigit(digit)}
                      disabled={submitting || !selectedStaff}
                      className="min-h-[56px] rounded-xl bg-bg border border-border text-2xl font-bold text-ink tabular-nums hover:bg-border/50 active:bg-primary-soft cursor-pointer disabled:opacity-50"
                    >
                      {digit}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleClear}
                    disabled={submitting || pin.length === 0}
                    className="min-h-[56px] rounded-xl bg-surface border border-border text-sm font-bold text-muted hover:bg-bg cursor-pointer disabled:opacity-50"
                  >
                    {language === 'hi' ? 'साफ़' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDigit('0')}
                    disabled={submitting || !selectedStaff}
                    className="min-h-[56px] rounded-xl bg-bg border border-border text-2xl font-bold text-ink tabular-nums hover:bg-border/50 active:bg-primary-soft cursor-pointer disabled:opacity-50"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={handleBackspace}
                    disabled={submitting || pin.length === 0}
                    className="min-h-[56px] rounded-xl bg-surface border border-border text-sm font-bold text-ink hover:bg-bg cursor-pointer inline-flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <Delete className="w-5 h-5" />
                    <span>{language === 'hi' ? 'हटाएं' : 'Del'}</span>
                  </button>
                </div>

                <div className="mt-3">
                  <Button
                    variant="primary"
                    size="lg"
                    fullWidth
                    disabled={pin.length !== 4 || submitting || !selectedStaff}
                    onClick={() => submitPin(pin)}
                  >
                    {t('login', language)}
                  </Button>
                </div>
              </Card>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
