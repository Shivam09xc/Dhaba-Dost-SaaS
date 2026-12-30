import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Check,
  ChefHat,
  ChevronDown,
  Clock,
  Flame,
  Globe,
  Menu,
  MessageCircle,
  Minus,
  QrCode,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { PLANS, submitManualUpiPayment } from '@/lib/dataLayer';
import { isValidUtr, mapUtrSubmissionError, normalizeUtr } from '@/lib/manualUpi';
import { formatRupees } from '@/lib/billing';
import { localUpiQrProvider } from '@/lib/paymentProvider';
import { useAppStore } from '@/store/useAppStore';
import { APP_CONFIG, resolveSubscriptionPayee } from '@/lib/appConfig';
import { buildSupportWhatsAppUrl } from '@/lib/contact';
import {
  CountUpNumber,
  SpotlightSection,
  TiltCard,
} from '@/components/LandingEffects';

const SUPPORT_PHONE = APP_CONFIG.supportPhone;

const EASE_PUNCH = [0.19, 1, 0.22, 1] as const;
const SPRING_SNAP = { type: 'spring' as const, stiffness: 380, damping: 26 };
const SPRING_BOUNCE = { type: 'spring' as const, stiffness: 450, damping: 20 };

const DEMO_MENU = [
  { id: 'dal', name: 'Dal Tadka', nameHi: 'दाल तड़का', label: 'Full', pricePaise: 16000 },
  { id: 'roti', name: 'Tandoori Roti', nameHi: 'तंदूरी रोटी', label: 'Piece', pricePaise: 1500 },
  { id: 'chai', name: 'Kulhad Chai', nameHi: 'कुल्हड़ चाय', label: 'Cup', pricePaise: 2000 },
  { id: 'paneer', name: 'Kadhai Paneer', nameHi: 'कड़ाही पनीर', label: 'Half', pricePaise: 14000 },
];

const TICKER_ITEMS = [
  '3-TAP BILLING',
  '100% OFFLINE MODE',
  'LIVE KITCHEN KOT',
  'EXACT UPI QR',
  '58MM & 80MM PRINT',
  'WHATSAPP RECEIPTS',
  'UDHAAR KHATA',
  'HINDI + ENGLISH',
  'DAY CLOSING TALLY',
];

export function LandingPage() {
  const navigate = useNavigate();
  const lang = useAppStore((s) => s.language);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);
  const currentUser = useAppStore((s) => s.currentUser);

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [activeFeatureIdx, setActiveFeatureIdx] = useState(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [showTopBtn, setShowTopBtn] = useState(false);

  useEffect(() => {
    const onScroll = () => setShowTopBtn(window.scrollY > 520);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const [dhabaName, setDhabaName] = useState('');
  const [phone, setPhone] = useState('');
  const [utr, setUtr] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingPay, setSubmittingPay] = useState(false);

  // Interactive Live Mini-POS state
  const [demoCart, setDemoCart] = useState<Record<string, number>>({ dal: 1, roti: 2 });
  const [demoKotFired, setDemoKotFired] = useState(false);

  const heroRef = useRef<HTMLDivElement | null>(null);
  const galleryRef = useRef<HTMLDivElement | null>(null);

  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 30,
    restDelta: 0.001,
  });

  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });

  const showcaseY = useTransform(heroScroll, [0, 1], [0, -56]);
  const showcaseScale = useTransform(heroScroll, [0, 1], [1, 0.94]);
  const showcaseRotateX = useTransform(heroScroll, [0, 1], [0, 8]);
  const badgeLeftY = useTransform(heroScroll, [0, 1], [0, -90]);
  const badgeRightY = useTransform(heroScroll, [0, 1], [0, -120]);
  const heroTextY = useTransform(heroScroll, [0, 1], [0, 42]);

  const demoTotalPaise = useMemo(
    () =>
      DEMO_MENU.reduce((sum, item) => sum + (demoCart[item.id] ?? 0) * item.pricePaise, 0),
    [demoCart]
  );

  const demoQty = useMemo(
    () => Object.values(demoCart).reduce((sum, q) => sum + q, 0),
    [demoCart]
  );

  const updateDemoQty = (id: string, delta: number) => {
    setDemoKotFired(false);
    setDemoCart((prev) => {
      const next = Math.max(0, (prev[id] ?? 0) + delta);
      return { ...prev, [id]: next };
    });
  };

  const selectedPlan = useMemo(
    () => PLANS.find((p) => p.id === selectedPlanId) ?? null,
    [selectedPlanId]
  );

  const getPlanPricePaise = (monthlyPaise: number) =>
    billingCycle === 'yearly' ? monthlyPaise * 10 : monthlyPaise;

  const subscriptionPayee = resolveSubscriptionPayee(APP_CONFIG);

  const paymentIntent = useMemo(() => {
    if (!selectedPlan || selectedPlan.pricePaise <= 0 || !subscriptionPayee.available) return null;
    try {
      return localUpiQrProvider.createIntent({
        upiId: subscriptionPayee.upiId,
        payeeName: subscriptionPayee.payeeName,
        amountPaise: getPlanPricePaise(selectedPlan.pricePaise),
        note: `DD ${selectedPlan.name} ${billingCycle}`,
      });
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlan, billingCycle, subscriptionPayee.available]);

  const scrollGallery = (dir: 'left' | 'right') => {
    if (!galleryRef.current) return;
    galleryRef.current.scrollBy({
      left: dir === 'right' ? 360 : -360,
      behavior: 'smooth',
    });
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedPlan || !paymentIntent || submittingPay) return;

    const cleanName = dhabaName.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanUtr = normalizeUtr(utr);

    if (cleanName.length < 2) {
      setFormError(lang === 'hi' ? 'अपने ढाबे का नाम लिखें।' : 'Please enter your dhaba name.');
      return;
    }
    if (cleanPhone.length < 10) {
      setFormError(
        lang === 'hi' ? 'सही 10 अंकों का मोबाइल नंबर डालें।' : 'Enter a valid 10-digit mobile number.'
      );
      return;
    }
    if (!isValidUtr(cleanUtr)) {
      setFormError(mapUtrSubmissionError('INVALID_UTR', lang));
      return;
    }

    setSubmittingPay(true);
    try {
      // Server RPC requires signed-in owner + restaurant, computes price from public.plans,
      // rejects duplicate UTRs, and saves status='created' / verification_state='verification_pending'.
      const res = await submitManualUpiPayment({
        planId: selectedPlan.id,
        billingCycle,
        utr: cleanUtr,
        referenceNote: `${paymentIntent.transactionRef} | ${cleanName} | ${cleanPhone}`,
      });

      if (!res.ok) {
        setFormError(mapUtrSubmissionError(res.error, lang));
        return;
      }

      navigate('/payment-status', {
        state: {
          planName: selectedPlan.name,
          billingCycle: res.payment.billing_cycle,
          amountPaise: res.payment.amount_paise,
          dhabaName: cleanName,
          phone: cleanPhone,
          utr: res.payment.utr ?? cleanUtr,
          ref: paymentIntent.transactionRef,
          submittedAt: res.payment.created_at,
          status: 'verification_pending',
        },
      });
    } finally {
      setSubmittingPay(false);
    }
  };

  const spotlights = [
    {
      id: 'billing',
      Icon: Zap,
      tabLabel: lang === 'hi' ? '3-टैप बिलिंग' : '3-Tap Billing',
      title:
        lang === 'hi'
          ? 'भीड़ के समय भी बिजली सी तेज़ बिलिंग'
          : 'Built for Peak Rush Hour',
      desc:
        lang === 'hi'
          ? 'टेबल चुनें, हाफ/फुल आइटम टैप करें और तुरंत GST + राउंड-ऑफ बिल तैयार करें।'
          : 'Pick a table, tap Half/Full variants, send KOT, and fire exact GST + round-off bills in seconds.',
      points:
        lang === 'hi'
          ? ['हाफ/फुल वेरिएंट व वेज/नॉन-वेज मार्क', 'ऑटो CGST + SGST और राउंड-ऑफ', 'पार्सल ऑर्डर एक टैप में']
          : ['Half/Full variants & Veg/Non-Veg marks', 'Exact integer-paise CGST + SGST maths', 'One-tap Parcel orders'],
      metricLabel: lang === 'hi' ? 'औसत बिल समय' : 'Avg Bill Time',
      metricValue: '6 sec',
      rows: [
        { label: 'Dal Tadka (Full)', qty: '×1', price: '₹160' },
        { label: 'Butter Tandoori Roti', qty: '×4', price: '₹80' },
        { label: 'Kulhad Chai', qty: '×2', price: '₹40' },
      ],
      total: '₹294',
      badge: lang === 'hi' ? 'टेबल T3 · चालू' : 'Table T3 · Live',
    },
    {
      id: 'offline',
      Icon: WifiOff,
      tabLabel: lang === 'hi' ? '100% ऑफलाइन' : '100% Offline',
      title:
        lang === 'hi'
          ? 'नेट बंद हो जाए, फिर भी गल्ला चलता रहे'
          : 'Zero Downtime, Zero Panic',
      desc:
        lang === 'hi'
          ? 'सारे बिल IndexedDB में सुरक्षित रहते हैं और नेट आते ही ऑटो सिंक हो जाते हैं।'
          : 'Every bill saves locally first with unique FY device series (A/26-27/00001) and syncs cleanly online.',
      points:
        lang === 'hi'
          ? ['हर डिवाइस की अलग बिल सीरीज़', 'बिना डुप्लीकेट सिंक क्यू', 'लॉगआउट से पहले अनसिंक अलर्ट']
          : ['Unique FY bill series per device', 'Idempotent retry sync queue', 'Logout warning if unsynced'],
      metricLabel: lang === 'hi' ? 'लोकल सेफ मोड' : 'Local Safe Mode',
      metricValue: '100%',
      rows: [
        { label: 'A/26-27/00018', qty: 'Queued', price: '₹200' },
        { label: 'A/26-27/00019', qty: 'Queued', price: '₹340' },
        { label: 'A/26-27/00020', qty: 'Queued', price: '₹120' },
      ],
      total: '₹660',
      badge: lang === 'hi' ? 'ऑफलाइन सेफ मोड' : 'Offline Safe Queue',
    },
    {
      id: 'kitchen',
      Icon: ChefHat,
      tabLabel: lang === 'hi' ? 'किचन KOT' : 'Kitchen KDS',
      title:
        lang === 'hi'
          ? 'चिल्लाने की ज़रूरत नहीं — सीधा किचन स्क्रीन पर'
          : 'Instant Kitchen Tickets',
      desc:
        lang === 'hi'
          ? 'वेटर फोन से ऑर्डर डालता है और किचन स्क्रीन पर टाइमर व आवाज़ अलर्ट के साथ तुरंत दिखता है।'
          : 'Only new items hit the kitchen screen with live timers, cooking notes, and one-tap Ready alerts.',
      points:
        lang === 'hi'
          ? ['नया → बन रहा है → तैयार', 'नए ऑर्डर पर आवाज़ अलर्ट', 'आइटम नोट (कम तीखा / बिना प्याज़)']
          : ['New → Cooking → Ready in one tap', 'Optional Web Audio chime alert', 'Special cooking notes per dish'],
      metricLabel: lang === 'hi' ? 'किचन टाइम' : 'Avg Prep Time',
      metricValue: '04:12',
      rows: [
        { label: 'Paneer Butter Masala', qty: '×1', price: 'Cooking' },
        { label: 'Butter Naan (Less oil)', qty: '×3', price: 'Cooking' },
        { label: 'Jeera Rice (Half)', qty: '×1', price: 'Ready' },
      ],
      total: 'KOT #14',
      badge: lang === 'hi' ? 'किचन लाइव' : 'Kitchen Live',
    },
    {
      id: 'hisaab',
      Icon: BarChart3,
      tabLabel: lang === 'hi' ? 'पक्का हिसाब' : 'Daily Hisaab',
      title:
        lang === 'hi'
          ? 'दिन के अंत में एक मिनट में गल्ला मिलान'
          : 'Close Your Day in 60s',
      desc:
        lang === 'hi'
          ? 'कैश, UPI, कार्ड और उधार खाते का पूरा ब्योरा, खर्चा एंट्री, कम स्टॉक अलर्ट और CSV डाउनलोड।'
          : 'Expected vs actual cash difference, payment split, top dishes, expenses, low stock alerts & CSV export.',
      points:
        lang === 'hi'
          ? ['गल्ला मिलान (Expected vs Actual)', 'उधार खाता (Khata) रिमाइंडर', 'एक क्लिक में CSV रिपोर्ट']
          : ['Expected vs actual cash tally', 'Built-in customer Udhaar Khata', 'One-click CSV export'],
      metricLabel: lang === 'hi' ? 'आज की बिक्री' : "Today's Sales",
      metricValue: '₹18,450',
      rows: [
        { label: 'Cash (42 bills)', qty: '54%', price: '₹9,960' },
        { label: 'UPI QR (31 bills)', qty: '39%', price: '₹7,210' },
        { label: 'Udhaar Khata', qty: '7%', price: '₹1,280' },
      ],
      total: '₹18,450',
      badge: lang === 'hi' ? 'गल्ला बराबर ✓' : 'Cash Matched ✓',
    },
  ];

  const activeSpotlight = spotlights[activeFeatureIdx];

  const showcaseSlides = [
    {
      id: 'slide-order',
      tag: lang === 'hi' ? '01 · ऑर्डर स्क्रीन' : '01 · Order Screen',
      title: lang === 'hi' ? 'टैप करें, KOT भेजें' : 'Tap Items, Fire KOT',
      caption: lang === 'hi' ? 'हाफ/फुल और वेज/नॉन-वेज एक नज़र में' : 'Half/Full variants & Veg marks at a glance',
      render: (
        <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3.5 space-y-2.5 text-left">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#1C1917]">Table T1 · Hall</span>
            <span className="rounded-md bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-bold text-[#C2410C]">
              3 Items
            </span>
          </div>
          {[
            { name: 'Dal Tadka', meta: 'Full · ₹160', qty: '1' },
            { name: 'Tandoori Roti', meta: 'Piece · ₹15', qty: '4' },
            { name: 'Kulhad Chai', meta: 'Cup · ₹20', qty: '2' },
          ].map((row) => (
            <div key={row.name} className="flex items-center justify-between rounded-lg border border-[#E7E5E4] bg-white px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-[#15803D]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                </span>
                <div>
                  <div className="text-xs font-bold text-[#1C1917]">{row.name}</div>
                  <div className="text-[11px] text-[#57534E] tabular-nums">{row.meta}</div>
                </div>
              </div>
              <span className="rounded-md bg-[#FFF7ED] px-2 py-0.5 text-xs font-bold text-[#C2410C] tabular-nums">
                ×{row.qty}
              </span>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="rounded-lg bg-[#1C1917] py-2 text-center text-xs font-bold text-white">Send KOT</div>
            <div className="rounded-lg bg-[#C2410C] py-2 text-center text-xs font-bold text-white tabular-nums">Bill ₹260</div>
          </div>
        </div>
      ),
    },
    {
      id: 'slide-kds',
      tag: lang === 'hi' ? '02 · किचन डिस्प्ले' : '02 · Kitchen Display',
      title: lang === 'hi' ? 'लाइव KOT और टाइमर' : 'Live KOT & Timers',
      caption: lang === 'hi' ? 'एक टैप में New → Cooking → Ready' : 'One tap from New → Cooking → Ready',
      render: (
        <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3.5 space-y-2.5 text-left">
          <div className="rounded-xl border border-[#E7E5E4] border-t-4 border-t-[#C2410C] bg-white p-3 space-y-2.5">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[11px] font-bold text-[#57534E]">KOT #14</div>
                <div className="text-lg font-bold text-[#1C1917]">T1 · Hall</div>
              </div>
              <div className="text-right space-y-1">
                <span className="inline-block rounded-md border border-[#C2410C]/30 bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-bold text-[#C2410C]">
                  Cooking
                </span>
                <div className="flex items-center justify-end gap-1 text-[11px] font-bold text-[#57534E] tabular-nums">
                  <Clock className="h-3 w-3" /> 02:18
                </div>
              </div>
            </div>
            <div className="space-y-1.5 border-t border-[#E7E5E4] pt-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1C1917]">Dal Tadka (Full)</span>
                <span className="rounded bg-[#FAFAF9] px-1.5 py-0.5 font-bold tabular-nums">×1</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1C1917]">Tandoori Roti</span>
                <span className="rounded bg-[#FAFAF9] px-1.5 py-0.5 font-bold tabular-nums">×4</span>
              </div>
              <div className="text-[11px] font-semibold text-[#B45309]">Note: Less spicy</div>
            </div>
            <div className="rounded-lg bg-[#15803D] py-2 text-center text-xs font-bold text-white">
              Mark Ready ✓
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'slide-upi',
      tag: lang === 'hi' ? '03 · UPI QR पेमेंट' : '03 · UPI QR Checkout',
      title: lang === 'hi' ? 'सटीक राशि का QR' : 'Exact-Amount QR',
      caption: lang === 'hi' ? 'कैश + UPI स्प्लिट और "Paisa mila" लॉग' : 'Split Cash + UPI with manual confirmation',
      render: (
        <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3.5 text-center space-y-2">
          <div className="inline-flex h-[108px] w-[108px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#D6D3D1] bg-white p-2 text-[10px] font-bold uppercase tracking-wide text-[#78716C]">
            <QrCode className="h-10 w-10 text-[#A8A29E] mb-1" />
            <span>Sample QR</span>
            <span>Not Payable</span>
          </div>
          <div className="text-xl font-bold text-[#C2410C] tabular-nums">₹200.00</div>
          <div className="text-xs font-semibold text-[#57534E]">demo-sample · non-scannable</div>
          <div className="rounded-lg bg-[#15803D] py-2 text-xs font-bold text-white">
            Paisa mila · Confirm ✓
          </div>
        </div>
      ),
    },
    {
      id: 'slide-receipt',
      tag: lang === 'hi' ? '04 · थर्मल बिल' : '04 · Thermal Receipt',
      title: lang === 'hi' ? '58mm प्रिंट व WhatsApp' : '58mm Print & WhatsApp',
      caption: lang === 'hi' ? 'प्रिंटर हो या न हो, ग्राहक को तुरंत बिल' : 'Print cleanly or share on WhatsApp in 1 tap',
      render: (
        <div className="rounded-xl border border-[#E7E5E4] bg-white p-3.5 font-mono text-[11px] text-[#1C1917] space-y-1.5 text-left">
          <div className="border-b border-dashed border-[#D6D3D1] pb-1.5 text-center">
            <div className="font-bold">SHARMA HIGHWAY DHABA</div>
            <div className="text-[10px] text-[#57534E]">Bill: A/26-27/00042 · T1</div>
          </div>
          <div className="flex justify-between">
            <span>Dal Tadka (Full) ×1</span>
            <span className="tabular-nums">₹160.00</span>
          </div>
          <div className="flex justify-between">
            <span>Tandoori Roti ×2</span>
            <span className="tabular-nums">₹30.00</span>
          </div>
          <div className="flex justify-between border-t border-dashed border-[#D6D3D1] pt-1 text-[#57534E]">
            <span>CGST 2.5% + SGST 2.5%</span>
            <span className="tabular-nums">₹9.50</span>
          </div>
          <div className="flex justify-between border-t border-[#1C1917] pt-1 font-bold text-sm">
            <span>TOTAL</span>
            <span className="tabular-nums">₹200</span>
          </div>
          <div className="pt-1 text-center text-[10px] text-[#15803D] font-sans font-bold">
            WhatsApp Share Ready · 58mm / 80mm
          </div>
        </div>
      ),
    },
  ];

  const faqs = [
    {
      q: lang === 'hi' ? 'इंटरनेट बंद हो जाए तो क्या होगा?' : 'What if my internet stops?',
      a:
        lang === 'hi'
          ? 'कोई दिक्कत नहीं। सारा डेटा आपके फोन में सेव रहता है और नेट आते ही सिंक हो जाता है।'
          : 'Billing keeps working locally on your device and queues writes to sync when online.',
    },
    {
      q: lang === 'hi' ? 'पेमेंट करने के बाद प्लान कब चालू होगा?' : 'When does my plan activate after UPI payment?',
      a:
        lang === 'hi'
          ? 'UTR सबमिट करते ही स्टेटस "Verification pending" दिखेगा। बैंक में चेक होते ही एडमिन आपका प्लान चालू कर देंगे।'
          : 'After submitting your UTR, status shows "Verification pending" until Admin verifies the bank credit and activates your plan.',
    },
    {
      q: lang === 'hi' ? 'क्या थर्मल प्रिंटर खरीदना ज़रूरी है?' : 'Do I need a thermal printer?',
      a:
        lang === 'hi'
          ? 'नहीं। आप सीधे WhatsApp से बिल भेज सकते हैं। प्रिंटर बिल्कुल ऑप्शनल है।'
          : 'No. You can share receipts straight on WhatsApp. Thermal printers are optional.',
    },
    {
      q: lang === 'hi' ? 'क्या साल का प्लान लेने पर छूट मिलेगी?' : 'Is there a discount on yearly plans?',
      a:
        lang === 'hi'
          ? 'हाँ, सालाना प्लान पर 2 महीने बिल्कुल फ्री मिलते हैं।'
          : 'Yes — you pay for 10 months and get 12 months (2 months free).',
    },
    {
      q: lang === 'hi' ? 'क्या मेरा डेटा सुरक्षित है?' : 'Is my dhaba data safe if a plan expires?',
      a:
        lang === 'hi'
          ? 'बिल्कुल। प्लान खत्म होने पर अकाउंट सिर्फ read-only होता है — आपका कोई बिल या खाता डिलीट नहीं होता।'
          : 'Yes. Expired plans only become read-only. Your bills and khata data are never deleted.',
    },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-[#FAFAF9] text-[#1C1917] overflow-x-clip pb-20 md:pb-0">
        {/* Scroll Progress Line */}
        <motion.div
          style={{ scaleX: smoothProgress, transformOrigin: '0% 50%' }}
          className="fixed top-0 left-0 right-0 z-50 h-1 bg-[#C2410C]"
        />

        {/* Header */}
        <header className="sticky top-0 z-30 border-b border-[#E7E5E4] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <Link to="/pricing" className="flex items-center gap-2 min-w-0">
              <motion.div
                whileHover={{ rotate: -6, scale: 1.06 }}
                transition={SPRING_BOUNCE}
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-[#C2410C] text-sm sm:text-base font-bold text-white"
              >
                DD
              </motion.div>
              <div className="leading-tight min-w-0">
                <div className="text-sm sm:text-base font-bold text-[#1C1917] whitespace-nowrap truncate">
                  {lang === 'hi' ? 'ढाबा दोस्त' : 'Dhaba Dost'}
                </div>
                <div className="hidden sm:block text-xs text-[#57534E] whitespace-nowrap">
                  {lang === 'hi' ? 'तेज़ बिल, पक्का हिसाब' : 'Fast Billing, Simple Hisaab'}
                </div>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-6 text-sm font-bold text-[#57534E]">
              <a href="#try-live" className="hover:text-[#C2410C] transition-colors">
                {lang === 'hi' ? 'लाइव डेमो' : 'Try Live'}
              </a>
              <a href="#showcase" className="hover:text-[#C2410C] transition-colors">
                {lang === 'hi' ? 'टूर' : 'Tour'}
              </a>
              <a href="#features" className="hover:text-[#C2410C] transition-colors">
                {lang === 'hi' ? 'फ़ीचर्स' : 'Features'}
              </a>
              <a href="#plans" className="hover:text-[#C2410C] transition-colors">
                {lang === 'hi' ? 'कीमत' : 'Pricing'}
              </a>
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleLanguage}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-2.5 sm:px-3 text-xs sm:text-sm font-bold text-[#1C1917] cursor-pointer whitespace-nowrap hover:bg-[#F5F5F4]"
              >
                <Globe className="h-4 w-4 text-[#57534E]" />
                <span>{lang === 'hi' ? 'EN' : 'हिंदी'}</span>
              </button>
              <motion.div whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.96 }}>
                <Link
                  to={currentUser ? '/' : '/login'}
                  className="inline-flex min-h-[42px] items-center rounded-xl bg-[#C2410C] px-3 sm:px-4 text-xs sm:text-sm font-bold text-white whitespace-nowrap hover:bg-[#9A3412]"
                >
                  {currentUser
                    ? lang === 'hi'
                      ? 'ऐप'
                      : 'Open App'
                    : lang === 'hi'
                      ? 'लॉगिन'
                      : 'Login'}
                </Link>
              </motion.div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle navigation menu"
                className="inline-flex md:hidden h-[42px] w-[42px] items-center justify-center rounded-xl border border-[#E7E5E4] bg-white text-[#1C1917] cursor-pointer"
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {/* Mobile Slide-Down Nav Drawer */}
          <AnimatePresence initial={false}>
            {mobileMenuOpen && (
              <motion.nav
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: EASE_PUNCH }}
                className="md:hidden overflow-hidden border-t border-[#E7E5E4] bg-white"
              >
                <div className="grid grid-cols-2 gap-2 p-3">
                  {[
                    { href: '#try-live', label: lang === 'hi' ? 'लाइव डेमो' : 'Try Live' },
                    { href: '#showcase', label: lang === 'hi' ? 'प्रोडक्ट टूर' : 'Product Tour' },
                    { href: '#features', label: lang === 'hi' ? 'फ़ीचर्स' : 'Features' },
                    { href: '#plans', label: lang === 'hi' ? 'प्लान व कीमत' : 'Pricing' },
                  ].map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] text-sm font-bold text-[#1C1917] active:bg-[#FFF7ED]"
                    >
                      {item.label}
                    </a>
                  ))}
                </div>
              </motion.nav>
            )}
          </AnimatePresence>
        </header>

        {/* High-Energy Hero */}
        <section ref={heroRef} className="relative overflow-hidden bg-white">
          {/* Warm tandoor ember radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 left-1/2 h-[500px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(194,65,12,0.16),rgba(234,88,12,0.06)_45%,transparent_72%)]"
          />

          <div className="relative mx-auto max-w-6xl px-4 pt-12 pb-16 sm:pt-18 sm:pb-24">
            <motion.div style={{ y: heroTextY }} className="mx-auto max-w-4xl text-center space-y-6">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={SPRING_BOUNCE}
                className="inline-flex items-center gap-2 rounded-full border border-[#C2410C]/30 bg-[#FFF7ED] px-4 py-1.5 text-sm font-bold text-[#C2410C]"
              >
                <Flame className="h-4 w-4" />
                <span>
                  {lang === 'hi'
                    ? 'सुपरफास्ट · 100% ऑफलाइन · हिंदी + English'
                    : 'Superfast · 100% Offline · Hindi + English'}
                </span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.06, ease: EASE_PUNCH }}
                className="text-4xl font-bold tracking-tight text-[#1C1917] sm:text-6xl lg:text-7xl sm:leading-[1.03]"
              >
                {lang === 'hi' ? (
                  <>
                    3 टैप में बिल।{' '}
                    <span className="inline-block text-[#C2410C]">रॉकेट</span> जैसी स्पीड।
                  </>
                ) : (
                  <>
                    Bill in 3 taps.{' '}
                    <span className="inline-block text-[#C2410C]">Zero lag</span> on rush hour.
                  </>
                )}
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.14, ease: EASE_PUNCH }}
                className="mx-auto max-w-2xl text-base font-medium text-[#57534E] sm:text-xl leading-relaxed"
              >
                {lang === 'hi'
                  ? 'टेबल ऑर्डर, लाइव किचन KOT, सटीक UPI QR, उधार खाता और रोज़ का गल्ला मिलान — नेट बंद हो तब भी एक भी बिल नहीं रुकेगा।'
                  : 'Table orders, live kitchen KOT, exact-amount UPI QR, khata ledger, and day closing — keeps rolling even with zero internet.'}
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.22, ease: EASE_PUNCH }}
                className="flex flex-col justify-center gap-3 pt-1 sm:flex-row"
              >
                <motion.div whileHover={{ scale: 1.04, y: -2 }} whileTap={{ scale: 0.96 }}>
                  <Link
                    to={currentUser ? '/' : '/login'}
                    className="inline-flex min-h-[56px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-8 text-base font-bold text-white hover:bg-[#9A3412] shadow-sm"
                  >
                    <Sparkles className="h-5 w-5" />
                    <span>{lang === 'hi' ? '14 दिन फ्री ट्रायल शुरू करें' : 'Start 14-Day Free Trial'}</span>
                    <ArrowRight className="h-5 w-5" />
                  </Link>
                </motion.div>
                <motion.div whileHover={{ scale: 1.03, y: -2 }} whileTap={{ scale: 0.97 }}>
                  <a
                    href="#try-live"
                    className="inline-flex min-h-[56px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border-2 border-[#1C1917] bg-white px-8 text-base font-bold text-[#1C1917] hover:bg-[#1C1917] hover:text-white transition-colors"
                  >
                    <Zap className="h-5 w-5" />
                    <span>{lang === 'hi' ? 'अभी डेमो चलाकर देखें' : 'Try Live Mini-POS'}</span>
                  </a>
                </motion.div>
              </motion.div>
            </motion.div>

            {/* 3D Scroll-Parallax Workspace + Orbiting Floating Live Pills */}
            <div className="relative mx-auto mt-14 max-w-4xl">
              {/* Floating left badge */}
              <motion.div
                style={{ y: badgeLeftY }}
                initial={{ opacity: 0, x: -30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.4, ...SPRING_SNAP }}
                className="hidden lg:flex items-center gap-2.5 absolute -left-8 top-14 z-20 rounded-xl border border-[#E7E5E4] bg-white px-3.5 py-2.5 shadow-md"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#C2410C]">
                  <ChefHat className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-[11px] font-bold text-[#57534E]">KOT #14</div>
                  <div className="text-xs font-bold text-[#1C1917]">Cooking · 02:14</div>
                </div>
              </motion.div>

              {/* Floating right badge */}
              <motion.div
                style={{ y: badgeRightY }}
                initial={{ opacity: 0, x: 30 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.48, ...SPRING_SNAP }}
                className="hidden lg:flex items-center gap-2.5 absolute -right-8 bottom-16 z-20 rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-3.5 py-2.5 shadow-md"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#15803D] text-white">
                  <Check className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-[11px] font-bold text-[#15803D]">Paisa mila ✓</div>
                  <div className="text-xs font-bold text-[#1C1917] tabular-nums">UPI · ₹504.00</div>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 40, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.65, delay: 0.25, ease: EASE_PUNCH }}
                style={{
                  y: showcaseY,
                  scale: showcaseScale,
                  rotateX: showcaseRotateX,
                  transformPerspective: 1200,
                }}
                className="rounded-2xl border-2 border-[#1C1917] bg-[#FAFAF9] p-3.5 sm:p-5 shadow-lg"
              >
                <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3 mb-3 px-1">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 w-2.5 rounded-full bg-[#B91C1C]" />
                    <div className="h-2.5 w-2.5 rounded-full bg-[#B45309]" />
                    <div className="h-2.5 w-2.5 rounded-full bg-[#15803D]" />
                    <span className="ml-2 text-xs font-bold text-[#1C1917]">
                      Sharma Highway Dhaba · Live Counter
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#15803D]/30 bg-[#F0FDF4] px-2.5 py-0.5 text-[11px] font-bold text-[#15803D]">
                    <span className="h-2 w-2 rounded-full bg-[#15803D] animate-pulse" />
                    Online · Synced
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="grid grid-cols-2 gap-2.5 md:grid-cols-1">
                    <div className="rounded-xl border border-[#E7E5E4] bg-white p-3.5">
                      <div className="text-xs font-bold text-[#57534E]">
                        {lang === 'hi' ? 'आज की बिक्री' : "Today's Sales"}
                      </div>
                      <div className="mt-1 text-2xl font-bold text-[#1C1917] tabular-nums">₹18,450</div>
                      <div className="mt-0.5 text-[11px] font-bold text-[#15803D]">↑ 73 bills finalised</div>
                    </div>
                    <div className="rounded-xl border border-[#E7E5E4] bg-white p-3.5">
                      <div className="text-xs font-bold text-[#57534E]">
                        {lang === 'hi' ? 'चालू टेबल / KOT' : 'Open Tables / KOT'}
                      </div>
                      <div className="mt-1 text-2xl font-bold text-[#C2410C] tabular-nums">4 / 3</div>
                      <div className="mt-0.5 text-[11px] font-bold text-[#57534E]">Hall &amp; AC active</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E7E5E4] bg-white p-4 space-y-2.5 md:col-span-2">
                    <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-2">
                      <span className="text-sm font-bold text-[#1C1917]">Table T3 · Dine-In</span>
                      <span className="rounded-md bg-[#FFF7ED] px-2.5 py-0.5 text-xs font-bold text-[#C2410C]">
                        Bill Ready
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {[
                        { dish: 'Dal Tadka (Full)', amt: '₹160' },
                        { dish: 'Kadhai Paneer (Half)', amt: '₹140' },
                        { dish: 'Butter Roti ×4', amt: '₹80' },
                        { dish: 'Masala Lassi ×2', amt: '₹100' },
                      ].map((it) => (
                        <div
                          key={it.dish}
                          className="flex items-center justify-between rounded-lg bg-[#FAFAF9] px-3 py-2 text-xs font-semibold"
                        >
                          <span className="text-[#1C1917]">{it.dish}</span>
                          <span className="font-bold tabular-nums text-[#1C1917]">{it.amt}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7E5E4]">
                      <div>
                        <span className="text-xs font-medium text-[#57534E]">CGST+SGST (5%) incl.</span>
                        <div className="text-2xl font-bold text-[#C2410C] tabular-nums">₹504</div>
                      </div>
                      <div className="flex gap-2">
                        <span className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3.5 py-2 text-xs font-bold text-[#1C1917]">
                          Print 58mm
                        </span>
                        <span className="rounded-xl bg-[#15803D] px-4 py-2 text-xs font-bold text-white">
                          Paisa mila ✓
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Infinite Kinetic Marquee Ticker */}
        <div className="overflow-hidden border-y border-[#1C1917] bg-[#1C1917] py-3.5 text-white">
          <motion.div
            animate={{ x: ['0%', '-50%'] }}
            transition={{ duration: 22, ease: 'linear', repeat: Infinity }}
            className="flex w-max items-center gap-8 whitespace-nowrap"
          >
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                className="inline-flex items-center gap-8 text-xs sm:text-sm font-bold tracking-widest uppercase"
              >
                <span>{item}</span>
                <span className="h-2 w-2 rounded-full bg-[#C2410C]" />
              </span>
            ))}
          </motion.div>
        </div>

        {/* Interactive Live Mini-POS Demo ("Try It Right Here!") */}
        <section id="try-live" className="scroll-mt-20 py-16 sm:py-22 bg-[#FAFAF9]">
          <div className="mx-auto max-w-6xl px-4">
            <div className="text-center max-w-2xl mx-auto mb-10 space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF7ED] border border-[#C2410C]/30 px-3 py-1 text-xs font-bold uppercase text-[#C2410C]">
                <Zap className="h-3.5 w-3.5" />
                {lang === 'hi' ? 'असली बटन दबाकर देखें' : 'Interactive Playground'}
              </span>
              <h2 className="text-3xl font-bold text-[#1C1917] sm:text-4xl">
                {lang === 'hi' ? 'यहीं से पहला बिल बनाकर देखो' : 'Tap, Bill & Scan — Right Here'}
              </h2>
              <p className="text-sm sm:text-base text-[#57534E]">
                {lang === 'hi'
                  ? 'नीचे + / - दबाएं और देखें QR और टोटल कितनी तेज़ी से अपडेट होते हैं।'
                  : 'Tap + / − on any dish and watch the exact bill total and live UPI QR update instantaneously.'}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
              {/* Menu tap cards */}
              <div className="lg:col-span-7 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {DEMO_MENU.map((item) => {
                  const qty = demoCart[item.id] ?? 0;
                  return (
                    <motion.div
                      key={item.id}
                      whileHover={{ y: -3 }}
                      transition={SPRING_SNAP}
                      className={`rounded-2xl border bg-white p-4 flex items-center justify-between gap-3 ${
                        qty > 0 ? 'border-[#C2410C]' : 'border-[#E7E5E4]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-[#15803D]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                          </span>
                          <span className="font-bold text-[#1C1917]">
                            {lang === 'hi' ? item.nameHi : item.name}
                          </span>
                        </div>
                        <div className="mt-1 text-sm font-bold text-[#57534E] tabular-nums">
                          {item.label} · {formatRupees(item.pricePaise)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.85 }}
                          onClick={() => updateDemoQty(item.id, -1)}
                          aria-label={`Remove ${item.name}`}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] text-[#1C1917] cursor-pointer hover:bg-[#F5F5F4]"
                        >
                          <Minus className="h-4 w-4" />
                        </motion.button>
                        <motion.span
                          key={qty}
                          initial={{ scale: 1.3 }}
                          animate={{ scale: 1 }}
                          transition={SPRING_BOUNCE}
                          className="w-7 text-center text-base font-bold tabular-nums text-[#1C1917]"
                        >
                          {qty}
                        </motion.span>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.85 }}
                          onClick={() => updateDemoQty(item.id, 1)}
                          aria-label={`Add ${item.name}`}
                          className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#C2410C] text-white cursor-pointer hover:bg-[#9A3412]"
                        >
                          <Plus className="h-4 w-4" />
                        </motion.button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              {/* Live Cart + Dynamic QR */}
              <div className="lg:col-span-5 rounded-2xl border-2 border-[#1C1917] bg-white p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
                  <div>
                    <div className="text-xs font-bold uppercase text-[#C2410C]">Live Preview</div>
                    <div className="text-base font-bold text-[#1C1917]">
                      {demoQty} {demoQty === 1 ? 'Item' : 'Items'} Selected
                    </div>
                  </div>
                  <motion.div
                    key={demoTotalPaise}
                    initial={{ scale: 1.18, color: '#C2410C' }}
                    animate={{ scale: 1, color: '#1C1917' }}
                    transition={SPRING_BOUNCE}
                    className="text-3xl font-bold tabular-nums"
                  >
                    {formatRupees(demoTotalPaise)}
                  </motion.div>
                </div>

                <div className="flex items-center gap-4 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                  <div className="flex h-[88px] w-[88px] shrink-0 flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#D6D3D1] bg-white p-1.5 text-center text-[9px] font-bold uppercase text-[#78716C]">
                    <QrCode className="h-8 w-8 text-[#A8A29E] mb-0.5" />
                    <span>Sample</span>
                    <span>Not Payable</span>
                  </div>
                  <div className="space-y-1 text-left">
                    <div className="text-xs font-bold uppercase text-[#57534E]">Sample UPI QR (Demo)</div>
                    <div className="text-sm font-bold text-[#1C1917]">Not scannable</div>
                    <div className="text-xs text-[#57534E]">
                      {demoTotalPaise > 0
                        ? `Demo amount: ${formatRupees(demoTotalPaise, true)}`
                        : 'Tap + to add an item'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    disabled={demoQty === 0}
                    onClick={() => setDemoKotFired(true)}
                    className="min-h-[48px] rounded-xl bg-[#1C1917] px-4 text-sm font-bold text-white cursor-pointer disabled:opacity-40"
                  >
                    {lang === 'hi' ? 'KOT भेजें' : 'Fire KOT'}
                  </motion.button>
                  <motion.div whileTap={{ scale: 0.95 }}>
                    <Link
                      to={currentUser ? '/' : '/login'}
                      className="flex min-h-[48px] items-center justify-center rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white hover:bg-[#9A3412]"
                    >
                      {lang === 'hi' ? 'असली ऐप खोलें →' : 'Open Real App →'}
                    </Link>
                  </motion.div>
                </div>

                <AnimatePresence>
                  {demoKotFired && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={SPRING_BOUNCE}
                      className="flex items-center justify-center gap-2 rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-3 py-2.5 text-sm font-bold text-[#15803D]"
                    >
                      <Check className="h-4 w-4" />
                      <span>
                        {lang === 'hi'
                          ? `KOT किचन स्क्रीन पर पहुंच गया (${demoQty} आइटम)!`
                          : `KOT fired to Kitchen screen (${demoQty} items)!`}
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </section>

        {/* Horizontal Scrollable Media Tour */}
        <section id="showcase" className="scroll-mt-20 border-t border-[#E7E5E4] bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#C2410C]">
                  {lang === 'hi' ? 'स्क्रॉल करके देखें' : 'Scrollable Product Tour'}
                </p>
                <h2 className="mt-1 text-2xl font-bold text-[#1C1917] sm:text-4xl">
                  {lang === 'hi' ? 'ऑर्डर से लेकर गल्ला मिलान तक' : 'From first tap to day closing'}
                </h2>
              </div>
              <div className="flex gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => scrollGallery('left')}
                  aria-label="Scroll left"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#D6D3D1] bg-[#FAFAF9] text-[#1C1917] cursor-pointer hover:bg-[#F5F5F4]"
                >
                  <ArrowLeft className="h-5 w-5" />
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => scrollGallery('right')}
                  aria-label="Scroll right"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#D6D3D1] bg-[#FAFAF9] text-[#1C1917] cursor-pointer hover:bg-[#F5F5F4]"
                >
                  <ArrowRight className="h-5 w-5" />
                </motion.button>
              </div>
            </div>

            <div
              ref={galleryRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const cardWidth = el.firstElementChild?.getBoundingClientRect().width ?? 310;
                const idx = Math.round(el.scrollLeft / (cardWidth + 16));
                setActiveSlideIdx(Math.max(0, Math.min(showcaseSlides.length - 1, idx)));
              }}
              style={{ WebkitOverflowScrolling: 'touch' }}
              className="flex snap-x snap-mandatory gap-4 overflow-x-auto no-scrollbar pb-3 scroll-smooth"
            >
              {showcaseSlides.map((slide, idx) => (
                <motion.div
                  key={slide.id}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-80px' }}
                  transition={{ duration: 0.45, delay: idx * 0.07, ease: EASE_PUNCH }}
                  className="w-[84vw] max-w-[330px] shrink-0 snap-center sm:snap-start"
                >
                  <TiltCard className="h-full rounded-2xl border border-[#E7E5E4] bg-white p-4 space-y-3 hover:border-[#C2410C]/50 transition-colors">
                    <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-[#C2410C]">
                      {slide.tag}
                    </span>
                    {slide.render}
                    <div className="pt-1">
                      <h3 className="text-base font-bold text-[#1C1917]">{slide.title}</h3>
                      <p className="text-sm text-[#57534E]">{slide.caption}</p>
                    </div>
                  </TiltCard>
                </motion.div>
              ))}
            </div>

            {/* Reactive Scroll Dots for Mobile/Touch */}
            <div className="flex justify-center gap-2 pt-2">
              {showcaseSlides.map((slide, idx) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Go to slide ${idx + 1}`}
                  onClick={() => {
                    if (!galleryRef.current) return;
                    const cardWidth = galleryRef.current.firstElementChild?.getBoundingClientRect().width ?? 310;
                    galleryRef.current.scrollTo({ left: idx * (cardWidth + 16), behavior: 'smooth' });
                    setActiveSlideIdx(idx);
                  }}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    activeSlideIdx === idx ? 'w-7 bg-[#C2410C]' : 'w-2 bg-[#D6D3D1]'
                  }`}
                />
              ))}
            </div>
          </div>
        </section>

        {/* Interactive Feature Spotlight */}
        <section id="features" className="scroll-mt-20 border-t border-[#E7E5E4] bg-[#FAFAF9] py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 space-y-8">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#C2410C]">
                {lang === 'hi' ? 'असली काम की चीज़ें' : 'Feature Spotlight'}
              </p>
              <h2 className="text-2xl font-bold text-[#1C1917] sm:text-4xl">
                {lang === 'hi' ? 'हर रोल के लिए एकदम आसान' : 'Everything a busy dhaba needs'}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-center">
              {spotlights.map((item, idx) => {
                const Icon = item.Icon;
                const active = activeFeatureIdx === idx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveFeatureIdx(idx)}
                    className={`relative inline-flex min-h-[48px] items-center gap-2 rounded-xl px-4 text-sm font-bold cursor-pointer transition-colors ${
                      active ? 'text-white' : 'text-[#1C1917] border border-[#E7E5E4] bg-white hover:bg-[#F5F5F4]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="activeFeaturePill"
                        transition={SPRING_SNAP}
                        className="absolute inset-0 rounded-xl bg-[#C2410C]"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4" />
                    <span className="relative z-10">{item.tabLabel}</span>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeSpotlight.id}
                initial={{ opacity: 0, y: 16, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.99 }}
                transition={{ duration: 0.28, ease: EASE_PUNCH }}
                className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-center rounded-2xl border border-[#E7E5E4] bg-white p-5 sm:p-8"
              >
                <div className="space-y-4">
                  <span className="inline-flex items-center rounded-full border border-[#C2410C]/30 bg-[#FFF7ED] px-3 py-1 text-xs font-bold text-[#C2410C]">
                    {activeSpotlight.badge}
                  </span>
                  <h3 className="text-2xl font-bold text-[#1C1917] sm:text-3xl">
                    {activeSpotlight.title}
                  </h3>
                  <p className="text-base text-[#57534E] leading-relaxed">
                    {activeSpotlight.desc}
                  </p>
                  <ul className="space-y-2.5">
                    {activeSpotlight.points.map((pt) => (
                      <li key={pt} className="flex items-center gap-2.5 text-sm font-semibold text-[#1C1917]">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F0FDF4] text-[#15803D]">
                          <Check className="h-3.5 w-3.5" />
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-[#E7E5E4] bg-[#FAFAF9] p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
                    <span className="text-sm font-bold text-[#57534E]">{activeSpotlight.metricLabel}</span>
                    <span className="text-2xl font-bold text-[#C2410C] tabular-nums">
                      {activeSpotlight.metricValue}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {activeSpotlight.rows.map((r) => (
                      <div
                        key={r.label}
                        className="flex items-center justify-between rounded-xl border border-[#E7E5E4] bg-white px-3.5 py-2.5 text-sm"
                      >
                        <span className="font-semibold text-[#1C1917]">{r.label}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-semibold text-[#57534E]">{r.qty}</span>
                          <span className="font-bold text-[#1C1917] tabular-nums">{r.price}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E7E5E4]">
                    <span className="text-sm font-bold text-[#57534E]">Total</span>
                    <span className="text-2xl font-bold text-[#1C1917] tabular-nums">
                      {activeSpotlight.total}
                    </span>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </section>

        {/* Bold Dark Contrast Stats Band with Cursor Spotlight & Count-Up */}
        <SpotlightSection
          glowColor="rgba(194, 65, 12, 0.34)"
          radius={520}
          className="bg-[#1C1917] text-white py-16"
        >
          <div className="mx-auto max-w-6xl px-4 grid grid-cols-2 gap-4 sm:gap-6 sm:grid-cols-4">
            {[
              { node: <CountUpNumber to={4} suffix=" taps" />, label: lang === 'hi' ? 'मैक्स नया बिल' : 'Max taps per bill' },
              { node: <CountUpNumber to={100} suffix="%" />, label: lang === 'hi' ? 'ऑफलाइन सपोर्ट' : 'Offline capable' },
              { node: <span className="tabular-nums">58/80mm</span>, label: lang === 'hi' ? 'थर्मल प्रिंटिंग' : 'Thermal print' },
              { node: <CountUpNumber to={199} prefix="₹" />, label: lang === 'hi' ? 'शुरुआती मासिक प्लान' : 'Starts / month' },
            ].map((stat, idx) => (
              <motion.div
                key={stat.label}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                whileHover={{ y: -6, scale: 1.03 }}
                transition={{ duration: 0.4, delay: idx * 0.08, ease: EASE_PUNCH }}
                className="rounded-2xl border border-white/15 bg-white/5 p-5 border-b-2 border-b-[#C2410C] backdrop-blur-sm"
              >
                <div className="text-3xl sm:text-4xl font-bold text-white">
                  {stat.node}
                </div>
                <div className="mt-1 text-sm font-medium text-[#D6D3D1]">{stat.label}</div>
              </motion.div>
            ))}
          </div>
        </SpotlightSection>

        {/* Plans & Pricing */}
        <section id="plans" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-16 sm:py-22 space-y-8">
          <div className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left">
            <div>
              <h2 className="text-3xl font-bold text-[#1C1917] sm:text-4xl">
                {lang === 'hi' ? 'सीधे और किफ़ायती प्लान' : 'Simple, Honest Pricing'}
              </h2>
              <p className="mt-1 text-sm text-[#57534E]">
                {lang === 'hi'
                  ? 'कोई छुपा हुआ चार्ज नहीं। सालाना प्लान पर 2 महीने फ्री।'
                  : 'No hidden charges. Pay yearly and get 2 months free.'}
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-[#E7E5E4] bg-white p-1 gap-1">
              {(['monthly', 'yearly'] as const).map((cycle) => {
                const active = billingCycle === cycle;
                return (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBillingCycle(cycle)}
                    className={`relative min-h-[44px] rounded-lg px-4 text-sm font-bold cursor-pointer transition-colors ${
                      active ? 'text-white' : 'text-[#1C1917]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="billingCyclePill"
                        transition={SPRING_SNAP}
                        className="absolute inset-0 rounded-lg bg-[#C2410C]"
                      />
                    )}
                    <span className="relative z-10">
                      {cycle === 'monthly'
                        ? lang === 'hi'
                          ? 'मासिक'
                          : 'Monthly'
                        : lang === 'hi'
                          ? 'सालाना (2 माह फ्री)'
                          : 'Yearly (2 mo free)'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan, idx) => {
              const pricePaise = getPlanPricePaise(plan.pricePaise);
              const isPro = plan.id === 'pro';
              return (
                <motion.div
                  key={plan.id}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-60px' }}
                  whileHover={{ y: -8, scale: 1.015 }}
                  transition={{ duration: 0.35, delay: idx * 0.06, ease: EASE_PUNCH }}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-5 ${
                    isPro ? 'border-2 border-[#C2410C] shadow-md' : 'border-[#E7E5E4]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-bold text-[#1C1917]">{plan.name}</h3>
                      {isPro && (
                        <span className="rounded-md bg-[#C2410C] px-2 py-0.5 text-xs font-bold text-white">
                          {lang === 'hi' ? 'लोकप्रिय' : 'Popular'}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#57534E]">{plan.target}</p>

                    <div className="my-4 text-3xl font-bold text-[#1C1917] tabular-nums">
                      <motion.span
                        key={`${plan.id}-${billingCycle}`}
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={SPRING_BOUNCE}
                        className="inline-block"
                      >
                        {formatRupees(pricePaise)}
                      </motion.span>
                      <span className="text-sm font-medium text-[#57534E]">
                        /{billingCycle === 'yearly' ? (lang === 'hi' ? 'साल' : 'yr') : lang === 'hi' ? 'माह' : 'mo'}
                      </span>
                    </div>

                    <ul className="space-y-2.5 text-sm text-[#1C1917]">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      if (plan.pricePaise === 0) {
                        navigate(currentUser ? '/' : '/login');
                      } else {
                        setFormError(null);
                        setSelectedPlanId(plan.id);
                      }
                    }}
                    className={`mt-6 inline-flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 text-sm font-bold cursor-pointer transition-colors ${
                      isPro
                        ? 'bg-[#C2410C] text-white hover:bg-[#9A3412]'
                        : plan.pricePaise === 0
                          ? 'border border-[#D6D3D1] bg-[#FAFAF9] text-[#1C1917] hover:bg-[#F5F5F4]'
                          : 'bg-[#1C1917] text-white hover:bg-[#292524]'
                    }`}
                  >
                    {plan.pricePaise === 0
                      ? lang === 'hi'
                        ? 'फ्री शुरू करें'
                        : 'Start Free'
                      : lang === 'hi'
                        ? 'UPI QR से पे करें'
                        : 'Pay via UPI QR'}
                  </motion.button>
                </motion.div>
              );
            })}
          </div>

          {/* 3-Step Verification Strip with Animated Progress Line */}
          <div className="rounded-2xl border border-[#E7E5E4] bg-white p-6 space-y-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#15803D]" />
              <h3 className="text-base font-bold text-[#1C1917]">
                {lang === 'hi' ? 'पेमेंट कैसे काम करता है (3 आसान स्टेप)' : 'How Payment Works (3 Simple Steps)'}
              </h3>
            </div>

            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#F5F5F4]">
              <motion.div
                initial={{ scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 1.2, ease: EASE_PUNCH }}
                style={{ transformOrigin: '0% 50%' }}
                className="h-full w-full bg-[#C2410C]"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  step: 'Step 1',
                  title: lang === 'hi' ? 'प्लान चुनें और QR स्कैन करें' : 'Pick Plan & Scan UPI QR',
                  desc: lang === 'hi' ? 'PhonePe, GPay या Paytm से पे करें।' : 'Pay exact amount via any UPI app.',
                },
                {
                  step: 'Step 2',
                  title: lang === 'hi' ? '12 अंकों का UTR सबमिट करें' : 'Submit 12-Digit UTR',
                  desc: lang === 'hi' ? 'स्टेटस "Verification pending" दिखेगा।' : 'Status shows "Verification pending".',
                },
                {
                  step: 'Step 3',
                  title: lang === 'hi' ? 'एडमिन कन्फर्म → प्लान चालू' : 'Admin Verifies → Plan Active',
                  desc: lang === 'hi' ? 'बैंक एंट्री मैच होते ही प्लान चालू।' : 'Activated right after bank verification.',
                },
              ].map((s, idx) => (
                <motion.div
                  key={s.step}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-60px' }}
                  whileHover={{ y: -4 }}
                  transition={{ duration: 0.35, delay: idx * 0.12, ease: EASE_PUNCH }}
                  className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-4"
                >
                  <div className="text-xs font-bold uppercase text-[#C2410C]">{s.step}</div>
                  <div className="mt-1 font-bold text-[#1C1917]">{s.title}</div>
                  <p className="mt-1 text-sm text-[#57534E]">{s.desc}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Animated FAQ */}
        <section id="faq" className="scroll-mt-20 mx-auto max-w-3xl px-4 pb-16 space-y-5">
          <h2 className="text-2xl font-bold text-[#1C1917] text-center sm:text-3xl">
            {lang === 'hi' ? 'अक्सर पूछे जाने वाले सवाल' : 'Frequently Asked Questions'}
          </h2>
          <div className="space-y-2.5">
            {faqs.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-xl border border-[#E7E5E4] bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-4 text-left font-bold text-[#1C1917] cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <motion.span
                      animate={{ rotate: isOpen ? 180 : 0 }}
                      transition={{ duration: 0.2 }}
                    >
                      <ChevronDown className="h-5 w-5 shrink-0 text-[#57534E]" />
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.24, ease: EASE_PUNCH }}
                        className="overflow-hidden"
                      >
                        <p className="px-4 pb-4 text-sm text-[#57534E] leading-relaxed">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>

        {/* Footer */}
        <footer className="border-t border-[#E7E5E4] bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-[#57534E]">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-[#C2410C]" />
                <span>© 2026 Dhaba Dost · Made for Indian Dhabas</span>
              </div>
              <Link to="/privacy" className="font-semibold hover:text-[#1C1917] underline underline-offset-2">
                {lang === 'hi' ? 'गोपनीयता' : 'Privacy'}
              </Link>
              <Link to="/terms" className="font-semibold hover:text-[#1C1917] underline underline-offset-2">
                {lang === 'hi' ? 'शर्तें' : 'Terms'}
              </Link>
              <Link to="/contact" className="font-semibold hover:text-[#1C1917] underline underline-offset-2">
                {lang === 'hi' ? 'संपर्क करें' : 'Contact us'}
              </Link>
            </div>
            <a
              href={buildSupportWhatsAppUrl(SUPPORT_PHONE)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-4 font-semibold text-[#15803D]"
            >
              <MessageCircle className="h-4 w-4" />
              <span>{lang === 'hi' ? 'WhatsApp सहायता' : 'WhatsApp Support'}</span>
            </a>
          </div>
        </footer>

        {/* Smooth Scroll-to-Top Pill */}
        <AnimatePresence>
          {showTopBtn && (
            <motion.button
              type="button"
              aria-label="Scroll to top"
              initial={{ opacity: 0, y: 16, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.9 }}
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="fixed bottom-20 md:bottom-6 right-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-[#E7E5E4] bg-[#1C1917] text-white shadow-md cursor-pointer hover:bg-[#C2410C] transition-colors"
            >
              <ArrowUp className="h-5 w-5" />
            </motion.button>
          )}
        </AnimatePresence>

        {/* Sticky Mobile Quick-Action Bottom Bar */}
        <div className="fixed bottom-0 left-0 right-0 z-30 md:hidden border-t border-[#E7E5E4] bg-white/95 backdrop-blur-md px-3 py-2.5 pb-safe">
          <div className="flex items-center gap-2">
            <a
              href="#plans"
              className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-xl border border-[#D6D3D1] bg-[#FAFAF9] px-3 text-sm font-bold text-[#1C1917] active:bg-[#F5F5F4]"
            >
              {lang === 'hi' ? 'प्लान देखें' : 'Plans'}
            </a>
            <Link
              to={currentUser ? '/' : '/login'}
              className="inline-flex min-h-[46px] flex-[1.6] items-center justify-center gap-1.5 rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white active:bg-[#9A3412]"
            >
              <Sparkles className="h-4 w-4" />
              <span>{lang === 'hi' ? 'फ्री ट्रायल शुरू करें' : 'Start Free Trial'}</span>
            </Link>
          </div>
        </div>

        {/* Animated UPI QR Checkout Modal (Bottom Sheet on Mobile) */}
        <AnimatePresence>
          {selectedPlan && paymentIntent && (
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 sm:p-3 backdrop-blur-[2px]"
            >
              <motion.div
                initial={{ opacity: 0, y: 80 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 80 }}
                transition={SPRING_SNAP}
                className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-[#E7E5E4] bg-white shadow-lg"
              >
                <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
                  <div>
                    <h3 className="text-lg font-bold text-[#1C1917]">
                      {selectedPlan.name} (
                      {billingCycle === 'yearly'
                        ? lang === 'hi'
                          ? 'सालाना'
                          : 'Yearly'
                        : lang === 'hi'
                          ? 'मासिक'
                          : 'Monthly'}
                      )
                    </h3>
                    <p className="text-xs text-[#57534E]">
                      {lang === 'hi'
                        ? 'UPI QR स्कैन करें और UTR दर्ज करें'
                        : 'Scan UPI QR and submit your UTR'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPlanId(null)}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#E7E5E4] px-3 text-sm font-semibold text-[#1C1917] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                    <span>{lang === 'hi' ? 'बंद करें' : 'Close'}</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  <div className="flex flex-col items-center gap-2 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-4 text-center">
                    <div className="rounded-xl border border-[#E7E5E4] bg-white p-3">
                      <QRCodeSVG value={paymentIntent.qrUri} size={184} level="M" />
                    </div>
                    <div className="text-2xl font-bold text-[#C2410C] tabular-nums">
                      {formatRupees(paymentIntent.amountPaise, true)}
                    </div>
                    <div className="text-sm font-bold text-[#1C1917]">{paymentIntent.payeeName}</div>
                    <div className="text-xs font-semibold text-[#57534E]">{paymentIntent.upiId}</div>
                    <div className="text-xs font-mono text-[#57534E]">
                      Ref: {paymentIntent.transactionRef}
                    </div>
                  </div>

                  <form onSubmit={handleSubmitPayment} className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#57534E]">
                        {lang === 'hi' ? 'ढाबे का नाम' : 'Dhaba / Restaurant Name'}
                      </label>
                      <input
                        type="text"
                        required
                        value={dhabaName}
                        onChange={(e) => setDhabaName(e.target.value)}
                        placeholder="e.g. Sharma Highway Dhaba"
                        className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#57534E]">
                        {lang === 'hi' ? 'मोबाइल नंबर' : 'Mobile Number'}
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="9876543210"
                        className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base tabular-nums focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#57534E]">
                        {lang === 'hi'
                          ? '12 अंकों का UTR / रेफरेंस नंबर'
                          : '12-digit UTR / Reference Number'}
                      </label>
                      <input
                        type="text"
                        required
                        value={utr}
                        onChange={(e) => setUtr(e.target.value)}
                        placeholder="e.g. 436123456789"
                        className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base font-mono focus:border-[#C2410C] focus:outline-none"
                      />
                    </div>

                    {formError && (
                      <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#B91C1C]">
                        {formError}
                      </div>
                    )}

                    <button
                      type="submit"
                      className="inline-flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#15803D] px-4 text-base font-bold text-white cursor-pointer hover:bg-[#166534]"
                    >
                      {lang === 'hi' ? 'UTR सबमिट करें' : 'Submit UTR for Verification'}
                    </button>
                  </form>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
