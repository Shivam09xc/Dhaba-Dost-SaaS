import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  Globe,
  MessageCircle,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { formatRupees } from '@/lib/billing';
import { useAppStore } from '@/store/useAppStore';
import { APP_CONFIG } from '@/lib/appConfig';

export interface PaymentStatusState {
  planName: string;
  billingCycle: 'monthly' | 'yearly';
  amountPaise: number;
  dhabaName: string;
  phone?: string;
  utr: string;
  ref: string;
  submittedAt: string;
  status: 'verification_pending';
}

const SUPPORT_PHONE = APP_CONFIG.supportPhone;

export function PaymentStatusPage() {
  const location = useLocation();
  const lang = useAppStore((s) => s.language);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);
  const currentUser = useAppStore((s) => s.currentUser);

  const state = (location.state ?? null) as PaymentStatusState | null;

  const whatsappText = state
    ? `Hi Dhaba Dost team, I submitted payment for *${state.planName}* (${state.billingCycle}) — ${formatRupees(state.amountPaise, true)}.\nDhaba: ${state.dhabaName}\nUTR: ${state.utr}\nRef: ${state.ref}`
    : 'Hi Dhaba Dost team, I want to check my subscription payment status.';

  const whatsappUrl = `https://wa.me/${SUPPORT_PHONE}?text=${encodeURIComponent(whatsappText)}`;

  return (
    <div className="min-h-dvh bg-[#FAFAF9] text-[#1C1917]">
      {/* Header */}
      <header className="border-b border-[#E7E5E4] bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/pricing" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#C2410C] text-sm font-bold text-white">
              DD
            </div>
            <span className="text-base font-bold text-[#1C1917]">
              {lang === 'hi' ? 'ढाबा दोस्त' : 'Dhaba Dost'}
            </span>
          </Link>
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3 text-sm font-semibold text-[#1C1917] cursor-pointer"
          >
            <Globe className="h-4 w-4 text-[#57534E]" />
            <span>{lang === 'hi' ? 'EN' : 'हिंदी'}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-10 space-y-5">
        {!state ? (
          <div className="rounded-xl border border-[#E7E5E4] bg-white p-8 text-center space-y-4">
            <Clock className="mx-auto h-10 w-10 text-[#57534E]" />
            <h1 className="text-xl font-bold text-[#1C1917]">
              {lang === 'hi' ? 'कोई ताज़ा पेमेंट नहीं मिला' : 'No recent payment submission found'}
            </h1>
            <p className="text-sm text-[#57534E]">
              {lang === 'hi'
                ? 'प्लान चुनने और UPI QR से पेमेंट करने के लिए प्राइसिंग पेज पर जाएं।'
                : 'Go to the pricing page to pick a plan and submit your UPI UTR.'}
            </p>
            <Link
              to="/pricing"
              className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#C2410C] px-6 text-sm font-bold text-white hover:bg-[#9A3412]"
            >
              {lang === 'hi' ? 'प्लान व कीमत देखें' : 'View Plans & Pricing'}
            </Link>
          </div>
        ) : (
          <>
            {/* Status Card */}
            <div className="rounded-xl border border-[#E7E5E4] bg-white p-6 text-center space-y-3">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#B45309]/30 bg-[#FFFBEB] text-[#B45309]">
                <Clock className="h-8 w-8" />
              </div>

              <span className="inline-flex items-center rounded-full border border-[#B45309]/30 bg-[#FFFBEB] px-3 py-1 text-xs font-bold uppercase text-[#B45309]">
                {lang === 'hi' ? 'वेरिफिकेशन बाकी (Verification pending)' : 'Verification pending'}
              </span>

              <h1 className="text-2xl font-bold text-[#1C1917]">
                {lang === 'hi' ? 'आपका पेमेंट सबमिट हो गया!' : 'Payment Submitted!'}
              </h1>

              <p className="text-sm text-[#57534E]">
                {lang === 'hi'
                  ? 'बैंक एंट्री चेक होते ही एडमिन आपका प्लान चालू कर देंगे। तब तक इस स्क्रीन का स्क्रीनशॉट संभाल कर रखें।'
                  : 'Our team will verify the bank credit and activate your plan shortly. Save a screenshot of this receipt for reference.'}
              </p>

              <div className="pt-2 text-4xl font-bold text-[#C2410C] tabular-nums">
                {formatRupees(state.amountPaise, true)}
              </div>
            </div>

            {/* Receipt Details */}
            <div className="rounded-xl border border-[#E7E5E4] bg-white p-5 space-y-3 text-sm">
              <div className="flex items-center gap-2 border-b border-[#E7E5E4] pb-2 font-bold text-[#1C1917]">
                <ShieldCheck className="h-4 w-4 text-[#15803D]" />
                <span>{lang === 'hi' ? 'पेमेंट रसीद सारांश' : 'Submission Receipt'}</span>
              </div>

              <div className="flex justify-between gap-2">
                <span className="text-[#57534E]">{lang === 'hi' ? 'प्लान' : 'Plan'}</span>
                <span className="font-bold text-[#1C1917]">
                  {state.planName} ({state.billingCycle})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#57534E]">{lang === 'hi' ? 'ढाबा' : 'Dhaba'}</span>
                <span className="font-semibold text-[#1C1917]">{state.dhabaName}</span>
              </div>
              {state.phone && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#57534E]">{lang === 'hi' ? 'मोबाइल' : 'Phone'}</span>
                  <span className="font-semibold tabular-nums text-[#1C1917]">{state.phone}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#57534E]">UTR / Ref No</span>
                <span className="font-mono font-bold text-[#1C1917]">{state.utr}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#57534E]">{lang === 'hi' ? 'ऑर्डर रेफरेंस' : 'Order Ref'}</span>
                <span className="font-mono text-[#1C1917]">{state.ref}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#57534E]">{lang === 'hi' ? 'समय' : 'Submitted At'}</span>
                <span className="tabular-nums text-[#1C1917]">
                  {new Date(state.submittedAt).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-1 gap-3">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 text-base font-bold text-white hover:bg-[#166534]"
              >
                <MessageCircle className="h-5 w-5" />
                <span>
                  {lang === 'hi'
                    ? 'WhatsApp पर सपोर्ट को भेजें'
                    : 'Send Receipt to WhatsApp Support'}
                </span>
              </a>

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#D6D3D1] bg-white px-4 text-sm font-bold text-[#1C1917] cursor-pointer hover:bg-[#F5F5F4]"
              >
                <Printer className="h-4 w-4" />
                <span>{lang === 'hi' ? 'प्रिंट / सेव करें' : 'Print / Save Receipt'}</span>
              </button>

              <Link
                to={currentUser ? '/more?tab=subscription' : '/login'}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white hover:bg-[#9A3412]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>
                  {currentUser
                    ? lang === 'hi'
                      ? 'ऐप पर वापस जाएं'
                      : 'Back to App'
                    : lang === 'hi'
                      ? 'लॉगिन करें'
                      : 'Go to Login'}
                </span>
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
