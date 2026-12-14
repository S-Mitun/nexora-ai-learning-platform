import { Component, Suspense, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { cn } from '../../lib/cn';
import { applyUiLanguage } from '../../i18n';
import { applyLook } from '../../lib/appearance';
import { useMeContext } from '../../features/academics/hooks';
import { Drawer } from '../../components/ui/overlays';
import { Button, ErrorState, IconButton, Spinner } from '../../components/ui/primitives';
import { Brand, SidebarNav } from './Sidebar';
import { TopBar } from './TopBar';
import { CommandPalette } from './CommandPalette';

const COLLAPSE_KEY = 'nexora.sidebar.collapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Keeps a crash in one module from blanking the whole application. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="max-w-xl mx-auto py-10">
          <ErrorState title="This page failed to render" error={this.state.error}
                      onRetry={() => this.setState({ error: null })} />
        </div>
      );
    }
    return this.props.children;
  }
}

export function AppShell() {
  const { t } = useTranslation();
  const location = useLocation();
  const me = useMeContext();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // The saved profile language drives the whole UI (persisted across devices and logins).
  const uiLanguage = me.data?.profile.ui_language;
  useEffect(() => {
    if (uiLanguage) applyUiLanguage(uiLanguage);
  }, [uiLanguage]);
  // the saved look (text size, spacing, movement, focus) does the same; not read now: the browser keeps its copy
  const look = me.data?.appearance;
  useEffect(() => { if (look) applyLook(look); }, [look]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* storage unavailable — keep in-memory state */
      }
      return !c;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="min-h-screen bg-nexora-bg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70]
                                 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow-pop">
        {t('app.skip')}
      </a>

      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden lg:flex flex-col border-r border-nexora-border bg-nexora-surface-secondary transition-[width]',
        collapsed ? 'w-[4.5rem]' : 'w-[var(--nexora-sidebar-width)]')}>
        <Brand compact={collapsed} />
        <SidebarNav compact={collapsed} />
        <div className={cn('border-t border-nexora-border p-2', collapsed && 'flex justify-center')}>
          <IconButton label={collapsed ? t('nav.expand') : t('nav.collapse')} onClick={toggleCollapsed}>
            {collapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" aria-hidden /> : <PanelLeftClose className="w-[18px] h-[18px]" aria-hidden />}
          </IconButton>
        </div>
      </aside>

      <Drawer open={navOpen} onOpenChange={setNavOpen} title={t('nav.open_menu')}>
        <div className="flex h-full flex-col">
          <Brand />
          <SidebarNav onNavigate={() => setNavOpen(false)} />
          <div className="p-3"><Button variant="secondary" block onClick={() => setNavOpen(false)}>{t('nav.close_menu')}</Button></div>
        </div>
      </Drawer>

      <div className={cn('flex min-h-screen flex-col transition-[padding] print:!pl-0', collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-[var(--nexora-sidebar-width)]')}>
        <TopBar onOpenNav={() => setNavOpen(true)} onOpenPalette={() => setPaletteOpen(true)} />
        <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8 focus:outline-none">
          <div className="mx-auto w-full max-w-6xl">
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<div className="py-16 grid place-items-center"><Spinner /></div>}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
