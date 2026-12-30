import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Languages,
  MessageCircle,
  Send,
  UtensilsCrossed,
} from 'lucide-react';
import {
  buildContactFallbackWhatsAppUrl,
  buildSupportWhatsAppUrl,
  CONTACT_COOLDOWN_MS,
  getCooldownRemainingMs,
  readLastContactSubmitAt,
  saveLastContactSubmitAt,
  validateContactForm,
} from '@/lib/contact';
import { submitContactMessage } from '@/lib/dataLayer';
import { useAppStore } from '@/store/useAppStore';

export function ContactPage() {
  const navigate = useNavigate();
  const language = useAppStore((s) => s.language);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    phone?: string;
    message?: string;
  }>({});
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  const hi = language === 'hi';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});
    setStatusError(null);
    setFallbackUrl(null);

    const validation = validateContactForm({ name, phone, message, honeypot });

    // Silently reject honeypot bots without hitting the backend
    if (validation.isSpam) {
      setStatus('success');
      return;
    }

    if (!validation.valid) {
      setFieldErrors({
        name: validation.errors.name
          ? hi
            ? 'नाम 2 से 80 अक्षरों के बीच होना चाहिए।'
            : 'Name must be between 2 and 80 characters.'
          : undefined,
        phone: validation.errors.phone
          ? hi
            ? 'सही 10 अंकों का भारतीय मोबाइल नंबर दर्ज करें (6–9 से शुरू)।'
            : 'Enter a valid 10-digit Indian mobile number starting with 6–9.'
          : undefined,
        message: validation.errors.message
          ? hi
            ? 'संदेश 5 से 1000 अक्षरों के बीच होना चाहिए।'
            : 'Message must be between 5 and 1000 characters.'
          : undefined,
      });
      return;
    }

    const remainingMs = getCooldownRemainingMs(readLastContactSubmitAt());
    if (remainingMs > 0) {
      const secs = Math.ceil(remainingMs / 1000);
      setStatus('error');
      setStatusError(
        hi
          ? `कृपया ${secs} सेकंड बाद दोबारा संदेश भेजें।`
          : `Please wait ${secs} seconds before sending another message.`
      );
      setFallbackUrl(buildContactFallbackWhatsAppUrl(validation.normalized));
      return;
    }

    setStatus('sending');
    const res = await submitContactMessage({
      ...validation.normalized,
      honeypot,
    });

    if (!res.ok) {
      setStatus('error');
      setFallbackUrl(buildContactFallbackWhatsAppUrl(validation.normalized));
      if (res.code === 'NOT_CONFIGURED') {
        setStatusError(
          hi
            ? 'अभी संदेश सेव करने की सेवा उपलब्ध नहीं है। नीचे "WhatsApp पर भेजें" दबाएं।'
            : 'Message saving is currently unavailable. Tap "Send on WhatsApp" below.'
        );
      } else if (res.code === 'OFFLINE') {
        setStatusError(
          hi
            ? 'इंटरनेट कनेक्शन नहीं है। कृपया WhatsApp पर भेजें या ऑनलाइन आकर कोशिश करें।'
            : 'You are offline. Send on WhatsApp or try again when online.'
        );
      } else {
        setStatusError(
          hi
            ? 'संदेश सेव नहीं हो सका। आप इसे सीधे WhatsApp पर भेज सकते हैं।'
            : 'Could not save your message. You can send it directly on WhatsApp.'
        );
      }
      return;
    }

    saveLastContactSubmitAt(Date.now());
    setStatus('success');
    setName('');
    setPhone('');
    setMessage('');
    setHoneypot('');
  };

  return (
    <div className="min-h-dvh bg-[#FAFAF9] text-[#1C1917] flex flex-col">
      {/* Header */}
      <header className="border-b border-[#E7E5E4] bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#E7E5E4] bg-white px-3 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{hi ? 'वापस' : 'Back'}</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#C2410C] text-white shrink-0">
                <UtensilsCrossed className="h-4 w-4" />
              </div>
              <span className="font-bold text-base truncate">
                {hi ? 'संपर्क करें' : 'Contact Us'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E7E5E4] bg-white px-3 text-sm font-bold text-[#1C1917] hover:bg-[#F5F5F4] cursor-pointer"
          >
            <Languages className="h-4 w-4 text-[#C2410C]" />
            <span>{hi ? 'EN' : 'हिंदी'}</span>
          </button>
        </div>
      </header>

      {/* Body */}
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 space-y-5">
        <section className="rounded-2xl border border-[#E7E5E4] bg-white p-5 space-y-2">
          <h1 className="text-xl font-bold text-[#1C1917]">
            {hi ? 'Dhaba Dost सहायता टीम से बात करें' : 'Talk to Dhaba Dost Support'}
          </h1>
          <p className="text-sm text-[#57534E]">
            {hi
              ? 'बिलिंग, सेटअप या प्लान के लिए हमें संदेश भेजें या सीधे WhatsApp पर जुड़ें।'
              : 'Send us a message for billing, setup, or plan help — or reach us directly on WhatsApp.'}
          </p>
          <div className="pt-2">
            <a
              href={buildSupportWhatsAppUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-5 text-sm font-bold text-[#15803D] hover:bg-[#DCFCE7]"
            >
              <MessageCircle className="h-5 w-5 shrink-0" />
              <span>{hi ? 'WhatsApp सहायता' : 'WhatsApp Support'}</span>
            </a>
          </div>
        </section>

        <section className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <h2 className="text-base font-bold text-[#1C1917] mb-4">
            {hi ? 'संदेश भेजें' : 'Send a Message'}
          </h2>

          {status === 'success' ? (
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-[#15803D]">
                <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-sm">
                    {hi ? 'संदेश मिल गया!' : 'Message received!'}
                  </div>
                  <p className="text-xs mt-0.5">
                    {hi
                      ? 'हमारी टीम जल्द ही आपसे संपर्क करेगी। तुरंत मदद के लिए WhatsApp बटन का उपयोग करें।'
                      : 'Our team will get back to you soon. For urgent help, use the WhatsApp button above.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStatus('idle')}
                className="min-h-[44px] rounded-xl border border-[#15803D]/30 bg-white px-4 text-sm font-bold text-[#15803D] cursor-pointer"
              >
                {hi ? 'दूसरा संदेश भेजें' : 'Send Another Message'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
              {/* Honeypot field — hidden from humans, traps spam bots */}
              <div
                aria-hidden="true"
                className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden"
              >
                <label htmlFor="contact-website">Website</label>
                <input
                  id="contact-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div>
                <label
                  htmlFor="contact-name"
                  className="mb-1.5 block text-sm font-semibold text-[#1C1917]"
                >
                  {hi ? 'आपका नाम' : 'Your Name'} <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="contact-name"
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: undefined }));
                  }}
                  placeholder={hi ? 'जैसे: रमेश शर्मा' : 'e.g. Ramesh Sharma'}
                  className="min-h-[48px] w-full rounded-xl border border-[#D6D3D1] bg-white px-3 text-base text-[#1C1917] focus:border-[#C2410C] focus:outline-none"
                />
                {fieldErrors.name && (
                  <p className="mt-1 text-xs font-semibold text-[#B91C1C]">{fieldErrors.name}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="contact-phone"
                  className="mb-1.5 block text-sm font-semibold text-[#1C1917]"
                >
                  {hi ? 'मोबाइल नंबर (10 अंक)' : 'Indian Mobile Number (10 digits)'}{' '}
                  <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="contact-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                    if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: undefined }));
                  }}
                  placeholder="9876543210"
                  className="min-h-[48px] w-full rounded-xl border border-[#D6D3D1] bg-white px-3 text-base tabular-nums text-[#1C1917] focus:border-[#C2410C] focus:outline-none"
                />
                {fieldErrors.phone && (
                  <p className="mt-1 text-xs font-semibold text-[#B91C1C]">{fieldErrors.phone}</p>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="contact-message"
                    className="text-sm font-semibold text-[#1C1917]"
                  >
                    {hi ? 'संदेश' : 'Message'} <span className="text-[#B91C1C]">*</span>
                  </label>
                  <span className="text-xs text-[#57534E] tabular-nums">
                    {message.length}/1000
                  </span>
                </div>
                <textarea
                  id="contact-message"
                  rows={4}
                  maxLength={1000}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (fieldErrors.message) setFieldErrors((p) => ({ ...p, message: undefined }));
                  }}
                  placeholder={
                    hi
                      ? 'अपनी समस्या या सवाल लिखें...'
                      : 'Write your question or issue...'
                  }
                  className="w-full rounded-xl border border-[#D6D3D1] bg-white px-3 py-2.5 text-base text-[#1C1917] focus:border-[#C2410C] focus:outline-none"
                />
                {fieldErrors.message && (
                  <p className="mt-1 text-xs font-semibold text-[#B91C1C]">
                    {fieldErrors.message}
                  </p>
                )}
              </div>

              {status === 'error' && statusError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 space-y-3"
                >
                  <div className="flex items-start gap-2 text-sm font-semibold text-[#B91C1C]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{statusError}</span>
                  </div>
                  {fallbackUrl && (
                    <a
                      href={fallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#15803D] px-4 text-sm font-bold text-white hover:bg-[#166534]"
                    >
                      <MessageCircle className="h-5 w-5" />
                      <span>{hi ? 'WhatsApp पर भेजें' : 'Send on WhatsApp'}</span>
                    </a>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={status === 'sending'}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-4 text-base font-bold text-white hover:bg-[#9A3412] disabled:opacity-60 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>
                  {status === 'sending'
                    ? hi
                      ? 'भेजा जा रहा है...'
                      : 'Sending...'
                    : hi
                      ? 'संदेश भेजें'
                      : 'Send Message'}
                </span>
              </button>

              <p className="text-center text-xs text-[#57534E]">
                {hi
                  ? `स्पैम रोकने के लिए हर संदेश के बीच ${CONTACT_COOLDOWN_MS / 1000} सेकंड का अंतर है।`
                  : `Rate-limited to 1 message every ${CONTACT_COOLDOWN_MS / 1000} seconds to prevent spam.`}
              </p>
            </form>
          )}
        </section>

        <footer className="flex flex-wrap items-center justify-center gap-4 pb-4 text-xs font-semibold text-[#57534E]">
          <Link to="/pricing" className="underline underline-offset-2 hover:text-[#1C1917]">
            {hi ? 'प्लान देखें' : 'Pricing'}
          </Link>
          <Link to="/privacy" className="underline underline-offset-2 hover:text-[#1C1917]">
            {hi ? 'गोपनीयता' : 'Privacy'}
          </Link>
          <Link to="/terms" className="underline underline-offset-2 hover:text-[#1C1917]">
            {hi ? 'शर्तें' : 'Terms'}
          </Link>
        </footer>
      </main>
    </div>
  );
}
