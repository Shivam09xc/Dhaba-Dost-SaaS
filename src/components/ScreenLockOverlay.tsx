import { useState } from 'react';
import { Lock, AlertCircle } from 'lucide-react';
import { t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';

interface ScreenLockOverlayProps {
  open: boolean;
  userName: string;
  onUnlock: (pin: string) => Promise<{ ok: boolean; reason?: 'locked' | 'invalid' }>;
  onRecoverLogout: () => void;
}

/**
 * Shared idle-timeout screen lock overlay.
 * Verifies against salted hash via parent callback; never holds plaintext PIN.
 */
export function ScreenLockOverlay({
  open,
  userName,
  onUnlock,
  onRecoverLogout,
}: ScreenLockOverlayProps) {
  const lang = useAppStore((s) => s.language);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await onUnlock(pin);
      if (!res.ok) {
        setPin('');
        setError(
          res.reason === 'locked'
            ? t('accountLocked', lang)
            : t('wrongPin', lang)
        );
      } else {
        setPin('');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1C1917]/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#E7E5E4] bg-white p-6 space-y-4 text-center shadow-xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#FFF7ED] text-[#C2410C]">
          <Lock className="h-7 w-7" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-[#1C1917]">{t('screenLock', lang)}</h2>
          <p className="mt-1 text-sm text-[#57534E]">{userName}</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            required
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder={t('enterPin', lang)}
            className="min-h-[52px] w-full rounded-xl border border-[#D6D3D1] px-4 text-center text-2xl font-bold tracking-widest tabular-nums focus:border-[#C2410C] focus:outline-none"
          />

          {error && (
            <div className="flex items-center justify-center gap-1.5 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#B91C1C]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || pin.length < 4}
            className="min-h-[52px] w-full rounded-xl bg-[#C2410C] px-4 text-base font-bold text-white cursor-pointer hover:bg-[#9A3412] disabled:opacity-50"
          >
            {t('unlockApp', lang)}
          </button>
        </form>

        <button
          type="button"
          onClick={onRecoverLogout}
          className="text-xs font-semibold text-[#57534E] underline underline-offset-2 cursor-pointer"
        >
          {t('forgotPinRecover', lang)}
        </button>
      </div>
    </div>
  );
}
