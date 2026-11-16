/**
 * Nexora design-system primitives. Every screen composes these, so spacing, colour, focus and
 * disabled states stay consistent across modules.
 */
import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes,
  type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useId, useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

// ---------------------------------------------------------------------------------- Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-nexora-primary text-white hover:bg-nexora-primary-hover border border-transparent',
  secondary: 'bg-white text-nexora-text-main border border-nexora-border hover:bg-nexora-surface-subtle',
  ghost: 'bg-transparent text-nexora-text-main border border-transparent hover:bg-nexora-surface-secondary',
  danger: 'bg-nexora-danger text-white hover:opacity-90 border border-transparent',
};
const SIZE: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

/** Button styling for links (avoids nesting <button> inside <a>). */
export function buttonClass(variant: Variant = 'primary', size: Size = 'md', className?: string): string {
  return cn('inline-flex items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors', VARIANT[variant], SIZE[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, icon, block, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors',
        'disabled:opacity-55 disabled:cursor-not-allowed',
        VARIANT[variant], SIZE[size], block && 'w-full', className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string }>(function IconButton(
  { label, className, variant = 'ghost', children, ...rest }, ref,
) {
  return (
    <Button ref={ref} variant={variant} aria-label={label} title={label}
            className={cn('h-9 w-9 px-0', className)} {...rest}>
      {children}
    </Button>
  );
});

// ---------------------------------------------------------------------------------- Surfaces
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('bg-white border border-nexora-border rounded-2xl shadow-card', className)} {...rest} />;
}

export function CardHeader({ title, description, action, icon }: {
  title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5">
      <div className="flex items-start gap-2 min-w-0">
        {icon && <span className="text-nexora-primary mt-0.5 shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-nexora-text-main">{title}</h2>
          {description && <p className="text-sm text-nexora-text-secondary mt-0.5">{description}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)} {...rest} />;
}

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
const TONE: Record<Tone, string> = {
  neutral: 'bg-nexora-surface-secondary text-nexora-text-secondary',
  primary: 'bg-nexora-surface-highlight text-nexora-primary',
  success: 'bg-nexora-success-bg text-nexora-success',
  warning: 'bg-nexora-warning-bg text-nexora-warning',
  danger: 'bg-nexora-danger-bg text-nexora-danger',
};

export function Badge({ tone = 'neutral', className, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', TONE[tone], className)} {...rest} />;
}

export function Alert({ tone = 'primary', title, children, className }: {
  tone?: Exclude<Tone, 'neutral'>; title?: ReactNode; children?: ReactNode; className?: string;
}) {
  const border = { primary: 'border-nexora-border', success: 'border-emerald-200', warning: 'border-amber-200', danger: 'border-red-200' }[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'}
         className={cn('rounded-xl border px-4 py-3 text-sm', TONE[tone], border, className)}>
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cn(title && 'mt-0.5')}>{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------------- Forms
const CONTROL = 'w-full rounded-lg border border-nexora-border bg-nexora-surface-subtle px-3 text-sm text-nexora-text-main ' +
  'placeholder:text-nexora-text-secondary/70 focus:outline-none focus:ring-2 focus:ring-nexora-focus focus:bg-white ' +
  'disabled:opacity-60 aria-[invalid=true]:border-nexora-danger';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest }, ref,
) {
  return <input ref={ref} className={cn(CONTROL, 'h-10', className)} {...rest} />;
});

/**
 * Password field with an eye toggle. The toggle is a real button (keyboard + screen reader),
 * announces its state with aria-pressed and never submits the form.
 */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  function PasswordInput({ className, id, ...rest }, ref) {
    const { t } = useTranslation();
    const [visible, setVisible] = useState(false);
    const label = visible ? t('common.hide_password') : t('common.show_password');
    return (
      <div className="relative">
        <input ref={ref} id={id} type={visible ? 'text' : 'password'} spellCheck={false} autoCapitalize="none"
               className={cn(CONTROL, 'h-10 pr-11', className)} {...rest} />
        <button type="button" onClick={() => setVisible((v) => !v)} aria-label={label} title={label}
                aria-pressed={visible} aria-controls={id} disabled={rest.disabled}
                className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-nexora-text-secondary
                           hover:text-nexora-text-main disabled:opacity-50">
          {visible ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
        </button>
      </div>
    );
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, ...rest }, ref,
) {
  return <textarea ref={ref} className={cn(CONTROL, 'py-2 min-h-[6rem]', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, ...rest }, ref,
) {
  return <select ref={ref} className={cn(CONTROL, 'h-10', className)} {...rest} />;
});

/** Label + control + hint/error, wired with ids for screen readers. */
export function Field({ label, hint, error, children }: {
  label: ReactNode; hint?: ReactNode; error?: ReactNode;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-nexora-text-main">{label}</label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? <p id={`${id}-error`} className="text-xs text-nexora-danger">{error}</p>
        : hint ? <p id={`${id}-hint`} className="text-xs text-nexora-text-secondary">{hint}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------- Feedback
export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-nexora-text-secondary">
      <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> {label}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-lg bg-nexora-surface-highlight/70', className)} />;
}

export function ProgressBar({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}
         className="h-2 w-full rounded-full bg-nexora-surface-highlight overflow-hidden">
      <div className="h-full bg-nexora-primary transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: {
  icon?: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center text-center px-6 py-12">
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-nexora-surface-secondary text-nexora-primary">{icon}</div>}
      <h3 className="text-base font-semibold text-nexora-text-main">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-nexora-text-secondary">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', error, onRetry }: {
  title?: ReactNode; error?: unknown; onRetry?: () => void;
}) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
  return (
    <Alert tone="danger" title={title}>
      {message && <p>{message}</p>}
      {onRetry && <Button variant="secondary" size="sm" className="mt-2" onClick={onRetry}>Try again</Button>}
    </Alert>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-medium uppercase tracking-wide text-nexora-primary mb-1">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold text-nexora-text-main">{title}</h1>
        {description && <p className="mt-1 text-sm text-nexora-text-secondary max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
