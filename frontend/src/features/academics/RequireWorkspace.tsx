import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Notice } from '../auth/AuthLayout';
import { useMeContext } from './hooks';

/** Sends users without an active academic context to onboarding. */
export function RequireWorkspace({ children }: { children: ReactNode }) {
  const me = useMeContext();
  if (me.isLoading) {
    return <div className="min-h-screen grid place-items-center text-nexora-text-secondary" role="status">Loading your workspace…</div>;
  }
  if (me.isError) {
    return <div className="max-w-md mx-auto p-8"><Notice kind="error">{(me.error as Error).message}</Notice></div>;
  }
  if (!me.data?.active_context) return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
}
