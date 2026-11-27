import { lazy, Suspense, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import './i18n';
import { AuthProvider } from './features/auth/AuthProvider';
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
const MyLearningPage = lazy(() => import('./features/workspace/MyLearningPage').then((m) => ({ default: m.MyLearningPage })));
const ProgressPage = lazy(() => import('./features/workspace/ProgressPage').then((m) => ({ default: m.ProgressPage })));
const SubjectsPage = lazy(() => import('./features/subjects/SubjectsPage').then((m) => ({ default: m.SubjectsPage })));
const SubjectWorkspacePage = lazy(() => import('./features/subjects/SubjectWorkspacePage').then((m) => ({ default: m.SubjectWorkspacePage })));
const CurriculumPage = lazy(() => import('./features/curriculum/CurriculumPage').then((m) => ({ default: m.CurriculumPage })));
const TopicPage = lazy(() => import('./features/subjects/TopicPage').then((m) => ({ default: m.TopicPage })));
const MaterialsPage = lazy(() => import('./features/materials/MaterialsPage').then((m) => ({ default: m.MaterialsPage })));
const AssistantPage = lazy(() => import('./features/assistant/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const NotesPage = lazy(() => import('./features/notes/NotesPage').then((m) => ({ default: m.NotesPage })));
const ContextsPage = lazy(() => import('./features/academics/ContextsPage').then((m) => ({ default: m.ContextsPage })));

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
          <Route path="/learning" element={<MyLearningPage />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="/subjects" element={<SubjectsPage />} />
          <Route path="/subjects/:subjectId" element={<SubjectWorkspacePage />} />
          <Route path="/subjects/:subjectId/topics/:topicId" element={<TopicPage />} />
          <Route path="/curriculum" element={<CurriculumPage />} />
          <Route path="/materials" element={<MaterialsPage />} />
          <Route path="/assistant" element={<AssistantPage />} />
          <Route path="/notes" element={<NotesPage />} />
          {modules.map((item) => (
            <Route key={item.key} path={item.path} element={<ModulePage item={item} />} />
          ))}
          <Route path="/settings" element={<SettingsPage />}>
            <Route index element={<Navigate to="account" replace />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="academics" element={<ContextsPage />} />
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

export default function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <AppProviders client={queryClient}>
      <BrowserRouter future={ROUTER_FUTURE}>
        <AppRoutes />
      </BrowserRouter>
    </AppProviders>
  );
}
