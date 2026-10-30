import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Clock, FileQuestion, HelpCircle, Lock, Search, X } from 'lucide-react';
import { cn } from '../lib/format';
import type { CorrectionStatus, Mark, RecordState, SessionStatus, Tone } from '../types';

// ---------------------------------------------------------------------------
// Status pill — status is always colour plus a written label, never colour alone.
// ---------------------------------------------------------------------------

const TONE: Record<Tone, { pill: string; dot: string }> = {
  green: { pill: 'bg-ok-fill text-ok-text ring-[#CBE7D3]', dot: 'bg-ok-dot' },
  red: { pill: 'bg-bad-fill text-bad-text ring-[#F7CFCF]', dot: 'bg-bad-dot' },
  amber: { pill: 'bg-warn-fill text-warn-text ring-[#F6DDB0]', dot: 'bg-warn-dot' },
  gray: { pill: 'bg-mute-fill text-mute-text ring-line', dot: 'bg-mute-dot' },
  info: { pill: 'bg-info-fill text-info-text ring-[#D3DDEB]', dot: 'bg-info-dot' },
};

export function Pill({
  tone, children, dot = true, dashed = false, icon, className, size = 'sm',
}: { tone: Tone; children: ReactNode; dot?: boolean; dashed?: boolean; icon?: ReactNode; className?: string; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold ring-1 ring-inset shadow-xs transition-colors',
        size === 'sm' ? 'px-2.5 py-0.5 text-xs' : 'px-3 py-1 text-[13px]',
        dashed ? 'border border-dashed border-mute-dot bg-white text-mute-text ring-0' : TONE[tone].pill,
        className,
      )}
    >
      {icon ?? (dot && <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dashed ? 'border border-mute-dot bg-white' : TONE[tone].dot)} aria-hidden="true" />)}
      {children}
    </span>
  );
}

export const RecordPill = ({ state }: { state: RecordState }) => {
  switch (state) {
    case 'draft': return <Pill tone="gray" icon={<Clock className="h-3 w-3" />}>Draft</Pill>;
    case 'incomplete': return <Pill tone="amber" icon={<AlertTriangle className="h-3 w-3" />}>Incomplete Records</Pill>;
    case 'reviewed': return <Pill tone="info" icon={<Check className="h-3 w-3" />}>Reviewed</Pill>;
    case 'finalized': return <Pill tone="info" icon={<Lock className="h-3 w-3" />}>Finalized</Pill>;
  }
};

export const SessionPill = ({ status }: { status: SessionStatus }) =>
  status === 'conducted' ? <Pill tone="green" icon={<CheckCircle2 className="h-3 w-3" />}>Conducted</Pill>
    : status === 'cancelled' ? <Pill tone="gray" icon={<X className="h-3 w-3" />}>Cancelled</Pill>
      : <Pill tone="info" icon={<Clock className="h-3 w-3" />}>Scheduled</Pill>;

export const MarkPill = ({ mark, size }: { mark: Mark; size?: 'sm' | 'md' }) =>
  mark === 'present' ? <Pill tone="green" dot={false} icon={<Check className="h-3.5 w-3.5" />} size={size}>Present</Pill>
    : mark === 'absent' ? <Pill tone="red" dot={false} icon={<X className="h-3.5 w-3.5" />} size={size}>Absent</Pill>
      : <Pill tone="gray" dashed dot={false} icon={<HelpCircle className="h-3.5 w-3.5 text-ink-400" />} size={size}>Unmarked</Pill>;

export const CorrectionPill = ({ status }: { status: CorrectionStatus }) =>
  status === 'auto' ? <Pill tone="green">Auto-applied</Pill>
    : status === 'pending' ? <Pill tone="amber">Pending</Pill>
    : status === 'info_requested' ? <Pill tone="info">Info Requested</Pill>
      : status === 'approved' ? <Pill tone="green">Approved</Pill>
        : <Pill tone="red">Rejected</Pill>;

/** Attendance percentage pill measured strictly against the institutional statutory line (RULE-ATT-001). */
export const PctPill = ({ pct, label, threshold = 75 }: { pct: number; label?: string; threshold?: number }) => (
  <Pill tone={pct < threshold ? 'red' : 'green'} className="tabular-nums">
    {label ? `${label} ` : ''}{pct.toFixed(1)}%
  </Pill>
);

// ---------------------------------------------------------------------------
// Buttons & Link Controls
// ---------------------------------------------------------------------------

type Variant = 'primary' | 'secondary' | 'danger' | 'link' | 'ghost' | 'navy';
type Size = 'sm' | 'md' | 'lg';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover active:bg-accent-active shadow-sm disabled:bg-mute-fill disabled:text-ink-400 disabled:shadow-none border border-transparent',
  secondary: 'bg-white text-ink-900 border border-line-strong hover:bg-surface hover:border-ink-400 active:bg-slate-100 shadow-xs disabled:text-ink-400 disabled:border-line disabled:bg-surface',
  danger: 'bg-white text-bad-text border border-[#E8A3A3] hover:bg-bad-fill active:bg-red-100 shadow-xs disabled:text-ink-400 disabled:border-line',
  link: 'text-accent hover:underline px-0 h-auto font-medium',
  ghost: 'text-ink-700 hover:bg-mute-fill hover:text-ink-900 active:bg-slate-200',
  navy: 'bg-navy text-white hover:bg-navy-800 active:bg-navy-900 shadow-sm border border-transparent',
};
const SIZE: Record<Size, string> = {
  sm: 'h-9 px-3 text-[13px] rounded-lg',
  md: 'h-10 px-4 text-sm rounded-lg',
  lg: 'h-12 px-5 text-[15px] rounded-lg',
};

const btnClass = (variant: Variant, size: Size, block?: boolean, className?: string) =>
  cn(
    'inline-flex items-center justify-center gap-2 font-semibold transition-all select-none',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed',
    VARIANT[variant], variant !== 'link' && SIZE[size], block && 'w-full', className,
  );

export function Button({
  variant = 'secondary', size = 'md', block, className, children, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; block?: boolean }) {
  return (
    <button type="button" className={btnClass(variant, size, block, className)} {...rest}>
      {children}
    </button>
  );
}

export function ButtonLink({
  to, state, variant = 'secondary', size = 'md', block, className, children,
}: { to: string; state?: any; variant?: Variant; size?: Size; block?: boolean; className?: string; children: ReactNode }) {
  return <Link to={to} state={state} className={btnClass(variant, size, block, className)}>{children}</Link>;
}

// ---------------------------------------------------------------------------
// Cards & Structural Layout Primitives
// ---------------------------------------------------------------------------

export function Card({ children, className, hoverable }: { children: ReactNode; className?: string; hoverable?: boolean }) {
  return (
    <div
      className={cn(
        'rounded-card border border-line bg-white shadow-card transition-shadow',
        hoverable && 'hover:shadow-card-hover hover:border-line-strong',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title, subtitle, actions, className,
}: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between', className)}>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-[28px] sm:leading-9">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[15px] leading-relaxed text-ink-600 max-w-4xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function KpiCard({
  label, value, valueTone, suffix, children, icon,
}: { label: string; value: ReactNode; valueTone?: 'red' | 'amber' | 'green'; suffix?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  return (
    <Card className="p-5 relative overflow-hidden">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-ink-500">{label}</span>
        {icon && <div className="text-ink-400">{icon}</div>}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span
          className={cn(
            'text-[30px] font-bold leading-9 tabular-nums tracking-tight',
            valueTone === 'red' ? 'text-bad-text' : valueTone === 'amber' ? 'text-warn-text' : valueTone === 'green' ? 'text-ok-text' : 'text-ink-900',
          )}
        >
          {value}
        </span>
        {suffix && <span className="text-[14px] font-medium text-ink-500">{suffix}</span>}
      </div>
      {children && <div className="mt-2.5 text-xs text-ink-600">{children}</div>}
    </Card>
  );
}

export function Logo({
  size = 40,
  light = false,
  src,
  shortName = 'GCOE',
}: {
  size?: number;
  light?: boolean;
  src?: string | null;
  shortName?: string;
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const abbr = (shortName || 'GCOE').trim().slice(0, 5).toUpperCase();

  if (src && !imgError) {
    return (
      <div
        className={cn(
          'flex shrink-0 items-center justify-center rounded-xl overflow-hidden shadow-xs bg-white border border-slate-200/90',
        )}
        style={{ width: size, height: size }}
      >
        <img
          src={src}
          alt={abbr}
          className="w-full h-full object-contain p-0.5"
          onError={() => setImgError(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg border font-bold tracking-wider select-none shadow-xs',
        light ? 'border-white/30 bg-white/10 text-white' : 'border-line-strong bg-navy text-white',
      )}
      style={{ width: size, height: size, fontSize: Math.max(9, size / 4.2) }}
      aria-label={`${abbr} Seal`}
    >
      {abbr}
    </div>
  );
}

export function AmsMark({ className }: { className?: string }) {
  return (
    <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg bg-navy text-[12px] font-bold tracking-wide text-white shadow-xs', className)}>
      AMS
    </div>
  );
}

export function Avatar({ initials, className }: { initials: string; className?: string }) {
  return (
    <div
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy text-[13px] font-bold text-white shadow-xs select-none',
        className,
      )}
    >
      {initials}
    </div>
  );
}

/** Accessible pulsating skeleton loader for async database queries & calculations. */
export function Skeleton({
  className,
  rounded = 'rounded-md',
  ...rest
}: { className?: string; rounded?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('animate-pulse bg-slate-200/80 dark:bg-slate-700/60', rounded, className)}
      aria-hidden="true"
      {...rest}
    />
  );
}

/** Standard inline spinner for real in-progress background operations. */
export function Spinner({
  className,
  size = 'md',
  label = 'Loading...',
}: { className?: string; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const sizeCls = size === 'sm' ? 'h-3.5 w-3.5 border-2' : size === 'lg' ? 'h-6 w-6 border-3' : 'h-4 w-4 border-2';
  return (
    <span
      className={cn('inline-block animate-spin rounded-full border-solid border-current border-r-transparent align-[-0.125em] motion-reduce:animate-[spin_1.5s_linear_infinite]', sizeCls, className)}
      role="status"
    >
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function Empty({
  children, icon, title, action,
}: { children?: ReactNode; icon?: ReactNode; title?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-subtle text-ink-400 mb-3">
        {icon ?? <FileQuestion className="h-6 w-6" />}
      </div>
      {title && <h3 className="text-base font-semibold text-ink-900 mb-1">{title}</h3>}
      <div className="max-w-md text-sm text-ink-500 leading-normal">{children}</div>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Form controls — desktop 40px, mobile 48px
// ---------------------------------------------------------------------------

const control = 'w-full rounded-lg border border-line-strong bg-white px-3.5 text-[15px] text-ink-900 placeholder:text-ink-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:bg-surface disabled:cursor-not-allowed transition-colors shadow-xs';

export function Field({
  label, required, error, hint, children, className,
}: { label: string; required?: boolean; error?: string; hint?: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink-900">
        {label}{required && <span className="font-normal text-bad-text"> (required)</span>}
      </label>
      {hint && <p id={`${id}-hint`} className="mb-2 text-[13px] text-ink-500">{hint}</p>}
      {children(id)}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-bad-text" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cn(control, 'h-12 sm:h-10', invalid && 'border-bad-dot focus:border-bad-dot focus:ring-bad-dot/20 text-bad-text', className)} {...rest} />;
}

export function Textarea({ className, invalid, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea className={cn(control, 'min-h-[88px] py-2.5', invalid && 'border-bad-dot focus:border-bad-dot focus:ring-bad-dot/20 text-bad-text', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(control, 'h-12 cursor-pointer pr-8 sm:h-10', className)} {...rest}>
      {children}
    </select>
  );
}

export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cn(control, 'h-12 pl-10 sm:h-10')}
      />
    </div>
  );
}

/** Segmented filter chips (All / Active / Inactive …). */
export function Chips<T extends string>({
  value, onChange, options, className,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-9 rounded-lg border px-3 text-[13px] font-semibold transition-all shadow-xs',
            value === o.value ? 'border-navy bg-navy text-white shadow-sm' : 'border-line-strong bg-white text-ink-700 hover:bg-surface hover:text-ink-900',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Underlined tabs with counts (Correction approvals). */
export function Tabs<T extends string>({
  value, onChange, options,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number; tone?: Tone }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line px-2" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            '-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-3.5 text-[14px] font-semibold transition-colors',
            value === o.value ? 'border-accent text-accent' : 'border-transparent text-ink-500 hover:text-ink-900 hover:border-line-strong',
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold tabular-nums', TONE[o.tone ?? 'gray'].pill)}>
              {o.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dialog — centred on desktop, bottom sheet on phones
// ---------------------------------------------------------------------------

export function Dialog({
  open, onClose, title, children, footer, wide,
}: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = setTimeout(() => {
      if (panel.current && !panel.current.contains(document.activeElement)) {
        (panel.current.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled]), select:not([disabled])') ?? panel.current)?.focus();
      }
    }, 0);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const node = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className={cn(
          'flex max-h-[90vh] w-full flex-col rounded-2xl bg-white shadow-2xl outline-none border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150',
          wide ? 'max-w-2xl' : 'max-w-lg',
        )}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200/90 px-6 py-4.5 bg-slate-50/90 shrink-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-1.5 rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5 flex-1 text-slate-800">{children}</div>
        {footer && (
          <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}

/** Alert banner (warning / offline / error / success). */
export function Banner({
  tone, icon, children, action, className,
}: { tone: 'amber' | 'red' | 'info' | 'green'; icon?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  const cls = {
    amber: 'bg-warn-fill border-warn-border text-warn-text',
    red: 'bg-bad-fill border-bad-border text-bad-text',
    info: 'bg-info-fill border-info-border text-ink-800',
    green: 'bg-ok-fill border-ok-border text-ok-text',
  }[tone];
  return (
    <div className={cn('flex items-center gap-3.5 rounded-card border px-4 py-3 text-sm shadow-xs', cls, className)} role="status">
      {icon && <span className="shrink-0 text-current">{icon}</span>}
      <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
      {action && <div className="shrink-0 font-semibold">{action}</div>}
    </div>
  );
}

/** GOV.UK style Error Summary component for form & workflow validation recovery. */
export function ErrorSummary({
  title = 'There is a problem', errors, onJump,
}: { title?: string; errors: { fieldId?: string; message: string }[]; onJump?: (fieldId: string) => void }) {
  if (!errors || errors.length === 0) return null;
  return (
    <div
      tabIndex={-1}
      role="alert"
      aria-labelledby="error-summary-title"
      className="mb-6 rounded-card border-2 border-bad-dot bg-bad-fill p-5 text-bad-text shadow-sm"
    >
      <h2 id="error-summary-title" className="text-base font-bold flex items-center gap-2">
        <AlertCircle className="h-5 w-5 shrink-0" />
        {title}
      </h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-6 text-sm">
        {errors.map((e, idx) => (
          <li key={idx}>
            {e.fieldId && onJump ? (
              <button
                type="button"
                onClick={() => onJump(e.fieldId!)}
                className="font-semibold underline underline-offset-2 hover:text-ink-900 text-left"
              >
                {e.message}
              </button>
            ) : (
              <span>{e.message}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
