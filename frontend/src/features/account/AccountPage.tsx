import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { api, ApiException } from '../../lib/api';
import type { Language, MeResponse } from '../../types';
import { useAuth } from '../auth/AuthProvider';
import { Field, Notice, PrimaryButton } from '../auth/AuthLayout';

const LANGUAGES: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'ta', label: 'தமிழ் (Tamil)' },
  { value: 'te', label: 'తెలుగు (Telugu)' },
];

export const meQueryKey = ['me'] as const;

export function useMe() {
  return useQuery({ queryKey: meQueryKey, queryFn: () => api.get<MeResponse>('/users/me') });
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-nexora-border rounded-2xl p-6 shadow-sm">
      <h2 className="flex items-center gap-2 text-base font-semibold text-nexora-text-main">{icon}{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function ProfileForm({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState(me.profile.full_name ?? '');
  const [ui, setUi] = useState<Language>(me.profile.ui_language);
  const [ai, setAi] = useState<Language>(me.profile.ai_language);
  useEffect(() => {
    setFullName(me.profile.full_name ?? '');
    setUi(me.profile.ui_language);
    setAi(me.profile.ai_language);
  }, [me]);

  const mutation = useMutation({
    mutationFn: () =>
      api.patch<MeResponse>('/users/me', {
        full_name: fullName.trim() || undefined,
        ui_language: ui,
        ai_language: ai,
      }),
    onSuccess: (data) => queryClient.setQueryData(meQueryKey, data),
  });

  const select = 'mt-1 w-full rounded-lg border border-nexora-border bg-nexora-surface-subtle px-3 py-2 text-sm';
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      <Field label="Full name" id="acct_full_name" value={fullName} maxLength={120}
             onChange={(e) => setFullName(e.target.value)} />
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block text-sm font-medium text-nexora-text-main">
          Interface language
          <select className={select} value={ui} onChange={(e) => setUi(e.target.value as Language)}>
            {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-nexora-text-main">
          AI answer language
          <select className={select} value={ai} onChange={(e) => setAi(e.target.value as Language)}>
            {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </label>
      </div>
      {mutation.isError && <Notice kind="error">{(mutation.error as Error).message}</Notice>}
      {mutation.isSuccess && <Notice kind="success">Profile saved.</Notice>}
      <div className="sm:w-48"><PrimaryButton type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? 'Saving…' : 'Save profile'}
      </PrimaryButton></div>
    </form>
  );
}

function PasswordForm({ providers }: { providers: string[] }) {
  const { setPassword, requestReauthentication } = useAuth();
  const [password, setPw] = useState('');
  const [nonce, setNonce] = useState('');
  const [needsNonce, setNeedsNonce] = useState(false);
  const [state, setState] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const googleOnly = providers.length > 0 && !providers.includes('email');

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 8) return setState({ kind: 'error', text: 'Use at least 8 characters.' });
    setBusy(true);
    setState(null);
    try {
      await setPassword(password, needsNonce ? nonce.trim() : undefined);
      setPw('');
      setNonce('');
      setNeedsNonce(false);
      setState({ kind: 'success', text: 'Password saved. You can now also sign in with e-mail and password.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the password.';
      if (/reauthenticat/i.test(message)) {
        await requestReauthentication();
        setNeedsNonce(true);
        setState({ kind: 'info', text: 'For security we e-mailed you a verification code. Enter it below.' });
      } else {
        setState({ kind: 'error', text: message });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">
        {googleOnly
          ? 'You signed up with Google. Add a password to also sign in with e-mail — your account, files and progress stay the same.'
          : 'Change the password used for e-mail sign-in.'}
      </p>
      <Field label={googleOnly ? 'New password' : 'New password'} id="acct_password" type="password"
             value={password} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
      {needsNonce && (
        <Field label="Verification code" id="acct_nonce" value={nonce} onChange={(e) => setNonce(e.target.value)}
               autoComplete="one-time-code" />
      )}
      {state && <Notice kind={state.kind}>{state.text}</Notice>}
      <div className="sm:w-48"><PrimaryButton type="submit" disabled={busy || !password}>
        {busy ? 'Saving…' : googleOnly ? 'Add password' : 'Change password'}
      </PrimaryButton></div>
    </form>
  );
}

export function AccountPage() {
  const { user, signOut } = useAuth();
  const me = useMe();
  const providers = (user?.app_metadata?.providers as string[] | undefined) ?? [];

  return (
    <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-nexora-text-main">Account</h1>
          <p className="text-sm text-nexora-text-secondary">Your identity, languages and sign-in methods.</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex items-center gap-2 rounded-lg border border-nexora-border bg-white px-3 py-2 text-sm
                     text-nexora-text-main hover:bg-nexora-surface-subtle"
        >
          <LogOut className="w-4 h-4" aria-hidden /> Sign out
        </button>
      </header>

      {me.isLoading && <p className="text-sm text-nexora-text-secondary" role="status">Loading your profile…</p>}
      {me.isError && (
        <Notice kind="error">
          {me.error instanceof ApiException && me.error.code === 'NETWORK_ERROR'
            ? 'The Nexora server is not reachable.'
            : (me.error as Error).message}
        </Notice>
      )}

      {me.data && (
        <>
          <Section icon={<ShieldCheck className="w-5 h-5 text-nexora-primary" aria-hidden />} title="Verified identity">
            <dl className="grid sm:grid-cols-2 gap-3 text-sm" data-testid="identity">
              <div><dt className="text-nexora-text-secondary">E-mail</dt><dd className="font-medium">{me.data.identity.email}</dd></div>
              <div><dt className="text-nexora-text-secondary">Sign-in methods</dt>
                <dd className="font-medium">{(me.data.identity.providers.length ? me.data.identity.providers : providers).join(', ') || '—'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-nexora-text-secondary">Account ID</dt>
                <dd className="font-mono text-xs break-all">{me.data.identity.id}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-nexora-text-secondary">
              Verified by the Nexora server from your signed session token.
            </p>
          </Section>
          <Section icon={<UserRound className="w-5 h-5 text-nexora-primary" aria-hidden />} title="Profile & languages">
            <ProfileForm me={me.data} />
          </Section>
          <Section icon={<KeyRound className="w-5 h-5 text-nexora-primary" aria-hidden />} title="Password">
            <PasswordForm providers={me.data.identity.providers.length ? me.data.identity.providers : providers} />
          </Section>
        </>
      )}
    </main>
  );
}
