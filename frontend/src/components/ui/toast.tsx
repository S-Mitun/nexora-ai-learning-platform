import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '../../lib/cn';

type ToastKind = 'success' | 'info' | 'error';
interface Toast { id: number; kind: ToastKind; title: string; description?: string }
interface ToastApi { notify: (toast: Omit<Toast, 'id'>) => void; dismiss: (id: number) => void }

const ToastContext = createContext<ToastApi | null>(null);

const ICON = {
  success: <CheckCircle2 className="w-4 h-4 text-nexora-success" aria-hidden />,
  info: <Info className="w-4 h-4 text-nexora-primary" aria-hidden />,
  error: <TriangleAlert className="w-4 h-4 text-nexora-danger" aria-hidden />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const notify = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = next.current++;
    setToasts((all) => [...all.slice(-3), { ...toast, id }]);
    window.setTimeout(() => dismiss(id), toast.kind === 'error' ? 8000 : 4000);
  }, [dismiss]);

  const api = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" aria-atomic="false"
           className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
               className={cn('pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3 shadow-pop animate-toast-in',
                 t.kind === 'error' ? 'border-red-200' : 'border-nexora-border')}>
            <span className="mt-0.5">{ICON[t.kind]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-nexora-text-main">{t.title}</p>
              {t.description && <p className="text-xs text-nexora-text-secondary mt-0.5">{t.description}</p>}
            </div>
            <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}
                    className="rounded p-0.5 text-nexora-text-secondary hover:bg-nexora-surface-secondary">
              <X className="w-3.5 h-3.5" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
