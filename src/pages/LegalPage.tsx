import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Globe, ShieldCheck } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export function LegalPage({ type }: { type: 'privacy' | 'terms' }) {
  const navigate = useNavigate();
  const lang = useAppStore((s) => s.language);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);

  const isPrivacy = type === 'privacy';

  return (
    <div className="min-h-dvh bg-[#FAFAF9] text-[#1C1917]">
      <header className="border-b border-[#E7E5E4] bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 text-sm font-bold text-[#1C1917] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 text-[#C2410C]" />
            <span>{lang === 'hi' ? 'वापस जाएं' : 'Back'}</span>
          </button>
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3 text-xs font-bold text-[#1C1917] cursor-pointer"
          >
            <Globe className="h-4 w-4 text-[#57534E]" />
            <span>{lang === 'hi' ? 'EN' : 'हिंदी'}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 space-y-6">
        <div className="flex items-center gap-2 text-[#C2410C]">
          <ShieldCheck className="h-6 w-6" />
          <span className="text-xs font-bold uppercase tracking-wider">Dhaba Dost · Legal</span>
        </div>

        <h1 className="text-3xl font-bold text-[#1C1917]">
          {isPrivacy
            ? lang === 'hi'
              ? 'गोपनीयता नीति (Privacy Policy)'
              : 'Privacy Policy'
            : lang === 'hi'
              ? 'नियम और शर्तें (Terms of Service)'
              : 'Terms of Service'}
        </h1>
        <p className="text-xs text-[#57534E]">Last updated: 27 December 2026</p>

        {isPrivacy ? (
          <div className="space-y-4 rounded-2xl border border-[#E7E5E4] bg-white p-6 text-sm leading-relaxed text-[#1C1917]">
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">1. Data We Store</h2>
              <p className="text-[#57534E]">
                Dhaba Dost stores your restaurant profile, menu items, tables, orders, KOTs, bills,
                khata ledger entries, expenses, stock items, and staff role records. All bills and
                amounts are stored as integer paise.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">2. Offline-First Local Storage</h2>
              <p className="text-[#57534E]">
                When offline, your business records are saved locally inside your browser&apos;s
                IndexedDB so billing never stops. When cloud sync is enabled, records are transmitted
                over HTTPS to your isolated multi-tenant Supabase database protected by Row Level Security (RLS).
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">3. Tenant Isolation &amp; Security</h2>
              <p className="text-[#57534E]">
                Every table is scoped to your restaurant&apos;s unique <code>restaurant_id</code>.
                One restaurant can never view or modify another restaurant&apos;s data. Staff PINs are
                stored only as cryptographic hashes.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">4. Data Retention &amp; Expiry</h2>
              <p className="text-[#57534E]">
                We never delete your bills or khata data if a subscription expires. Expired accounts
                simply enter read-only mode so you always retain access to your historical records.
              </p>
            </section>
          </div>
        ) : (
          <div className="space-y-4 rounded-2xl border border-[#E7E5E4] bg-white p-6 text-sm leading-relaxed text-[#1C1917]">
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">1. Immutable Bills &amp; Audit Trail</h2>
              <p className="text-[#57534E]">
                Finalised bills cannot be edited or deleted. Corrections must be made by cancelling a
                bill with a required reason, which is recorded permanently in <code>audit_logs</code>.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">2. GST &amp; Tax Responsibility</h2>
              <p className="text-[#57534E]">
                GST mode (off / exclusive / inclusive) and tax rates are configurable in your
                Settings. You are responsible for confirming applicable GST rates and compliance
                requirements with your Chartered Accountant (CA).
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">3. Subscriptions &amp; Manual Payments</h2>
              <p className="text-[#57534E]">
                Paid plans activate after payment verification (via verified webhook or admin check
                of submitted UPI UTR). Cancelled or expired subscriptions fall back to read-only
                mode without deleting your business data.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-bold">4. Acceptable Use</h2>
              <p className="text-[#57534E]">
                Keep staff PINs and owner credentials private. Dhaba Dost provides tools for
                small restaurant billing and tracking and is provided on an as-is basis during pilot
                deployments.
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
