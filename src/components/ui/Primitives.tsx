import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'md' | 'lg';
  fullWidth?: boolean;
}

const BUTTON_VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-primary text-white border border-primary hover:bg-primary-hover active:bg-primary-hover disabled:opacity-50',
  secondary:
    'bg-surface text-ink border border-border-strong hover:bg-bg active:bg-border/40 disabled:opacity-50',
  danger:
    'bg-danger text-white border border-danger hover:bg-red-800 active:bg-red-900 disabled:opacity-50',
  ghost:
    'bg-transparent text-ink border border-transparent hover:bg-border/40 active:bg-border/60 disabled:opacity-50',
  success:
    'bg-success text-white border border-success hover:bg-green-800 active:bg-green-900 disabled:opacity-50',
};

const BUTTON_SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  md: 'min-h-[48px] px-4 py-2.5 text-base font-semibold rounded-xl',
  lg: 'min-h-[56px] px-6 py-3.5 text-lg font-bold rounded-xl',
};

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={[
        'inline-flex items-center justify-center gap-2 cursor-pointer select-none transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
        'disabled:cursor-not-allowed',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
}

export function Card({ padded = true, className = '', children, ...rest }: CardProps) {
  return (
    <div
      className={[
        'bg-surface border border-border rounded-xl shadow-[0_1px_2px_rgba(28,25,23,0.04)]',
        padded ? 'p-4' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'success' | 'danger' | 'warning' | 'primary';
}

const BADGE_VARIANTS: Record<NonNullable<BadgeProps['variant']>, string> = {
  neutral: 'bg-bg text-muted border-border',
  success: 'bg-success-soft text-success border-success/30',
  danger: 'bg-danger-soft text-danger border-danger/30',
  warning: 'bg-warning-soft text-warning border-warning/30',
  primary: 'bg-primary-soft text-primary border-primary/30',
};

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-sm font-semibold border whitespace-nowrap',
        BADGE_VARIANTS[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </span>
  );
}

export interface VegMarkProps {
  veg: boolean;
  label?: string;
}

/**
 * Classic Indian FSSAI dietary indicator:
 * - Veg: green square with green circle
 * - Non-Veg: red-brown square with red-brown triangle
 */
export function VegMark({ veg, label }: VegMarkProps) {
  const title = label ?? (veg ? 'Veg' : 'Non-Veg');
  return (
    <span
      className="inline-flex items-center gap-1.5 shrink-0"
      title={title}
    >
      <span
        aria-hidden="true"
        className={[
          'inline-flex items-center justify-center w-4 h-4 rounded-[2px] border-[1.5px]',
          veg ? 'border-success' : 'border-[#8B261D]',
        ].join(' ')}
      >
        {veg ? (
          <span className="w-2 h-2 rounded-full bg-success" />
        ) : (
          <span
            className="w-0 h-0"
            style={{
              borderLeft: '4px solid transparent',
              borderRight: '4px solid transparent',
              borderBottom: '7px solid #8B261D',
            }}
          />
        )}
      </span>
      <span className="sr-only">{title}</span>
    </span>
  );
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-4 bg-surface border border-border rounded-xl">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <p className="text-lg font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 text-base text-muted max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  closeLabel?: string;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
  closeLabel = 'Close',
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={[
          'w-full bg-surface border border-border rounded-t-2xl sm:rounded-xl shadow-lg max-h-[92dvh] flex flex-col',
          maxWidthClass,
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border shrink-0">
          <h2 id="modal-title" className="text-lg font-bold text-ink truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-xl border border-border text-sm font-semibold text-ink hover:bg-bg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
            <span>{closeLabel}</span>
          </button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="p-4 border-t border-border bg-bg/60 rounded-b-xl shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
