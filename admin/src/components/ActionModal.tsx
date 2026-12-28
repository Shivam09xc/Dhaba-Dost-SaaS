import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, X } from 'lucide-react';

export interface ActionModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  tone?: 'primary' | 'danger' | 'success';
  oldPreview: string;
  newPreview: string;
  confirmLabel: string;
  reasonPlaceholder?: string;
  extraFields?: ReactNode;
  validateExtra?: () => string | null;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

export function ActionModal({
  open,
  title,
  subtitle,
  tone = 'primary',
  oldPreview,
  newPreview,
  confirmLabel,
  reasonPlaceholder = 'Enter audit reason (required for every change)...',
  extraFields,
  validateExtra,
  onConfirm,
  onClose,
}: ActionModalProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
  }, [open, title]);

  if (!open) return null;

  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-[#B91C1C] hover:bg-[#991B1B] text-white'
      : tone === 'success'
        ? 'bg-[#15803D] hover:bg-[#166534] text-white'
        : 'bg-[#C2410C] hover:bg-[#9A3412] text-white';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validateExtra) {
      const extraErr = validateExtra();
      if (extraErr) {
        setError(extraErr);
        return;
      }
    }
    if (reason.trim().length < 5) {
      setError('Please enter a clear audit reason (minimum 5 characters).');
      return;
    }
    onConfirm(reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="action-modal-title"
    >
      <div className="w-full max-w-lg rounded-md border border-[#E7E5E4] bg-white">
        <div className="flex items-start justify-between border-b border-[#E7E5E4] px-5 py-4">
          <div className="flex items-start gap-2.5">
            {tone === 'danger' ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#C2410C]" />
            )}
            <div>
              <h2
                id="action-modal-title"
                className="text-base font-bold text-[#1C1917]"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-sm text-[#57534E]">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center gap-1 rounded px-2 text-sm font-medium text-[#57534E] hover:bg-[#F5F5F4] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
            <span>Close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          {extraFields}

          <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <div className="mb-2 text-xs font-semibold tracking-wide text-[#57534E] uppercase">
              Audit Preview (Old → New)
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex-1 rounded border border-[#E7E5E4] bg-white px-3 py-2 text-sm text-[#57534E]">
                <div className="text-[11px] font-medium uppercase">Before</div>
                <div className="mt-0.5 font-medium text-[#1C1917] break-words">
                  {oldPreview}
                </div>
              </div>
              <ArrowRight className="hidden h-4 w-4 shrink-0 text-[#57534E] sm:block" />
              <div className="flex-1 rounded border border-[#C2410C]/30 bg-[#FFF7ED] px-3 py-2 text-sm">
                <div className="text-[11px] font-medium text-[#C2410C] uppercase">
                  After
                </div>
                <div className="mt-0.5 font-semibold text-[#1C1917] break-words">
                  {newPreview}
                </div>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="action-reason"
              className="mb-1.5 block text-sm font-semibold text-[#1C1917]"
            >
              Reason <span className="text-[#B91C1C]">*</span>
            </label>
            <textarea
              id="action-reason"
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder={reasonPlaceholder}
              required
              className="w-full rounded border border-[#D6D3D1] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:border-[#C2410C]"
            />
            <p className="mt-1 text-xs text-[#57534E]">
              Recorded permanently in the append-only audit log with your admin ID and timestamp.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm font-medium text-[#B91C1C]"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-[#E7E5E4] pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded border border-[#D6D3D1] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`inline-flex min-h-[44px] items-center justify-center rounded px-4 text-sm font-semibold ${confirmBtnClass}`}
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
