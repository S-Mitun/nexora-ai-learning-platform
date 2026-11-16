import type { ReactNode } from 'react';
import { BookOpen } from 'lucide-react';
import { PasswordInput } from '../../components/ui/primitives';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-nexora-bg flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 mb-6 justify-center">
          <div className="w-10 h-10 rounded-xl bg-nexora-primary text-white grid place-items-center shadow-sm">
            <BookOpen className="w-5 h-5" aria-hidden />
          </div>
          <span className="text-xl font-bold tracking-tight text-nexora-text-main">NEXORA</span>
        </div>
        <section className="bg-white border border-nexora-border rounded-2xl shadow-sm p-6 sm:p-8">
          <h1 className="text-xl font-semibold text-nexora-text-main">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-nexora-text-secondary">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </section>
      </div>
    </main>
  );
}

export function Field({
  label, id, ...props
}: { label: string; id: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  if (props.type === 'password') {
    const { type: _type, ...rest } = props;
    void _type;
    return (
      <div>
        <label htmlFor={id} className="block text-sm font-medium text-nexora-text-main">{label}</label>
        <div className="mt-1"><PasswordInput id={id} {...rest} /></div>
      </div>
    );
  }
  return (
    <label htmlFor={id} className="block">
      <span className="text-sm font-medium text-nexora-text-main">{label}</span>
      <input
        id={id}
        {...props}
        className="mt-1 w-full rounded-lg border border-nexora-border bg-nexora-surface-subtle px-3 py-2 text-sm
                   text-nexora-text-main focus:outline-none focus:ring-2 focus:ring-nexora-focus"
      />
    </label>
  );
}

export function PrimaryButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="w-full rounded-lg bg-nexora-primary hover:bg-nexora-primary-hover text-white text-sm font-medium
                 py-2.5 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
    >
      {children}
    </button>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'info' | 'success'; children: ReactNode }) {
  const styles = {
    error: 'bg-red-50 border-red-200 text-red-800',
    info: 'bg-nexora-surface-secondary border-nexora-border text-nexora-text-main',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${styles}`}>
      {children}
    </div>
  );
}
