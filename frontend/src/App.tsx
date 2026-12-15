import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import './i18n';
import { AuthProvider, useAuth } from './features/auth/AuthProvider';
import { forgetCache, keepCache, restoreCache } from './lib/persist';
import { RequireAuth } from './features/auth/RequireAuth';
import { LoginPage } from './features/auth/LoginPage';
import { AuthCallbackPage } from './features/auth/AuthCallbackPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { RequireWorkspace } from './features/academics/RequireWorkspace';
import { AppShell } from './app/shell/AppShell';
import { ModulePage } from './app/shell/ModulePage';
import { NAV_ITEMS } from './app/shell/nav';
import { ToastProvider } from './components/ui/toast';
import { TooltipProvider } from './components/ui/overlays';
import { Spinner } from './components/ui/primitives';

const OnboardingPage = lazy(() => import('./features/academics/OnboardingPage').then((m) => ({ default: m.OnboardingPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AccountPage = lazy(() => import('./features/account/AccountPage').then((m) => ({ default: m.AccountPage })));
const HomePage = lazy(() => import('./features/workspace/HomePage').then((m) => ({ default: m.HomePage })));
const ProgressPage = lazy(() => import('./features/workspace/ProgressPage').then((m) => ({ default: m.ProgressPage })));
const SubjectsPage = lazy(() => import('./features/subjects/SubjectsPage').then((m) => ({ default: m.SubjectsPage })));
const SubjectWorkspacePage = lazy(() => import('./features/subjects/SubjectWorkspacePage').then((m) => ({ default: m.SubjectWorkspacePage })));
const TopicPage = lazy(() => import('./features/subjects/TopicPage').then((m) => ({ default: m.TopicPage })));
const AssistantPage = lazy(() => import('./features/assistant/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const NotesPage = lazy(() => import('./features/notes/NotesPage').then((m) => ({ default: m.NotesPage })));
const PracticePage = lazy(() => import('./features/practice/PracticePage').then((m) => ({ default: m.PracticePage })));
const TestPage = lazy(() => import('./features/practice/TestPage').then((m) => ({ default: m.TestPage })));
const RevisionPage = lazy(() => import('./features/revision/RevisionPage').then((m) => ({ default: m.RevisionPage })));
const GapMapPage = lazy(() => import('./features/gaps/GapMapPage').then((m) => ({ default: m.GapMapPage })));
const LabsPage = lazy(() => import('./features/labs/LabsPage').then((m) => ({ default: m.LabsPage })));
const LabPage = lazy(() => import('./features/labs/LabPage').then((m) => ({ default: m.LabPage })));
const FilesPage = lazy(() => import('./features/materials/FilesPage').then((m) => ({ default: m.FilesPage })));
const PathwaysPage = lazy(() => import('./features/pathways/PathwaysPage').then((m) => ({ default: m.PathwaysPage })));
const TopicLabPage = lazy(() => import('./features/labs/TopicLabPage').then((m) => ({ default: m.TopicLabPage })));
const NotificationsPage = lazy(() => import('./features/settings/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SecurityPage = lazy(() => import('./features/settings/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const DataPage = lazy(() => import('./features/settings/DataPage').then((m) => ({ default: m.DataPage })));
const ContextsPage = lazy(() => import('./features/academics/ContextsPage').then((m) => ({ default: m.ContextsPage })));

/** After the first screen is up, quietly load the code of the other main screens, so the first click on them does not
 * wait for a download (the browser keeps the module; the lazy pages above then open at once). */
function preloadScreens(): void {
  const load = () => {
    void import('./features/workspace/HomePage');
    void import('./features/subjects/SubjectsPage');
    void import('./features/subjects/SubjectWorkspacePage');
    void import('./features/assistant/AssistantPage');
    void import('./features/notes/NotesPage');
    void import('./features/practice/PracticePage');
    void import('./features/practice/TestPage');
    void import('./features/revision/RevisionPage');
    void import('./features/gaps/GapMapPage');
    void import('./features/labs/LabsPage');
    void import('./features/labs/ExperimentTab');
    void import('./features/pathways/PathwaysPage');
    void import('./features/subjects/TopicPage');
  };
  const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(load, { timeout: 4000 });
  else window.setTimeout(load, 2000);
}

export const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true } as const;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) => count < 2 && !(error as { status?: number }).status,
        refetchOnWindowFocus: false,
      },
    },
  });
}

/**
 * Old hub addresses from before the U2 merge (bookmarks, saved notifications, citation links) open the hub that now
 * holds them, keeping every query value and the #anchor: /materials?open=x&page=3 → /subjects?tab=files&open=x&page=3.
 */
function MovedTo({ path, tab }: { path: string; tab?: string }) {
  const { search, hash } = useLocation();
  const params = new URLSearchParams(search);
  if (tab) params.set('tab', tab);
  const query = params.toString();
  return <Navigate to={`${path}${query ? `?${query}` : ''}${hash}`} replace />;
}

function PageFallback() {
  return <div className="py-16 grid place-items-center"><Spinner /></div>;
}

function Protected() {
  return (
    <RequireAuth>
      <Suspense fallback={<PageFallback />}><Outlet /></Suspense>
    </RequireAuth>
  );
}

function Workspace() {
  return <RequireWorkspace><AppShell /></RequireWorkspace>;
}

export function AppRoutes() {
  const modules = NAV_ITEMS.filter((item) => !item.ready);
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/auth/reset" element={<ResetPasswordPage />} />
      <Route element={<Protected />}>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route element={<Workspace />}>
          <Route index element={<HomePage />} />
          <Route path="/learning" element={<MovedTo path="/" tab="learning" />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="/subjects" element={<SubjectsPage />} />
          <Route path="/subjects/:subjectId" element={<SubjectWorkspacePage />} />
          <Route path="/subjects/:subjectId/topics/:topicId" element={<TopicPage />} />
          <Route path="/curriculum" element={<MovedTo path="/subjects" tab="syllabus" />} />
          <Route path="/materials" element={<MovedTo path="/files" />} />
          <Route path="/files" element={<FilesPage />} />
          <Route path="/visual" element={<MovedTo path="/labs" />} />
          <Route path="/maps" element={<MovedTo path="/pathways" tab="maps" />} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/practice" element={<PracticePage />} />
          <Route path="/practice/:setId" element={<TestPage />} />
          <Route path="/revision" element={<RevisionPage />} />
          <Route path="/gaps" element={<GapMapPage />} />
          <Route path="/labs" element={<LabsPage />} />
          <Route path="/labs/:labId" element={<LabPage />} />
          <Route path="/pathways" element={<PathwaysPage />} />
          <Route path="/labs/topic/:designId" element={<TopicLabPage />} />
          {modules.map((item) => (
            <Route key={item.key} path={item.path} element={<ModulePage item={item} />} />
          ))}
          <Route path="/settings" element={<SettingsPage />}>
            <Route index element={<Navigate to="account" replace />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="academics" element={<ContextsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="security" element={<SecurityPage />} />
            <Route path="data" element={<DataPage />} />
          </Route>
          <Route path="/account" element={<Navigate to="/settings/account" replace />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** Everything except the router, so tests can mount routes inside a MemoryRouter. */
export function AppProviders({ client, children }: { client: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <TooltipProvider>
          <AuthProvider>{children}</AuthProvider>
        </TooltipProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

/** Keeps the last screens of the signed-in student in this browser (lib/persist) and drops them for anyone else. */
function CacheKeeper({ client, owner }: { client: QueryClient; owner: string | null }) {
  const { user, loading } = useAuth();
  const id = user?.id ?? null;
  useEffect(() => {
    if (loading) return undefined;
    if (!id) { // signed out: nothing of the last student stays on screen or on disk
      client.clear();
      forgetCache();
      return undefined;
    }
    if (owner && owner !== id) client.clear(); // another student's saved screens are never shown
    preloadScreens();
    return keepCache(client, id);
  }, [client, owner, id, loading]);
  return null;
}

export default function App() {
  const [queryClient] = useState(createQueryClient);
  const [owner] = useState(() => restoreCache(queryClient));
  return (
    <AppProviders client={queryClient}>
      <CacheKeeper client={queryClient} owner={owner} />
      <BrowserRouter future={ROUTER_FUTURE}>
        <AppRoutes />
      </BrowserRouter>
    </AppProviders>
  );
}
