import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, ChevronDown, Globe, LogOut, Menu as MenuIcon, Plus, Search, Settings2, UserRound } from 'lucide-react';
import { api } from '../../lib/api';
import { LANGUAGES, applyUiLanguage } from '../../i18n';
import type { Language, MeWithContext } from '../../types';
import { useAuth } from '../../features/auth/AuthProvider';
import { keys, useContextAction, useContexts, useMeContext } from '../../features/academics/hooks';
import { Button, IconButton } from '../../components/ui/primitives';
import { DropdownContent, DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';

function ContextSwitcher() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useMeContext();
  const contexts = useContexts();
  const activate = useContextAction('activate');
  const { notify } = useToast();
  const active = me.data?.active_context;
  const others = contexts.data?.filter((c) => !c.is_active && !c.archived_at) ?? [];

  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <button type="button"
                className="flex min-w-0 max-w-[22rem] items-center gap-2 rounded-lg border border-nexora-border bg-white px-3 py-1.5
                           text-left hover:bg-nexora-surface-subtle"
                aria-label={`${t('top.context')}: ${active?.title ?? ''}`}>
          <span className="min-w-0">
            <span className="block text-[10px] uppercase tracking-wide text-nexora-text-secondary">{t('top.context')}</span>
            <span className="block truncate text-sm font-medium text-nexora-text-main">{active?.title ?? '—'}</span>
          </span>
          <ChevronDown className="w-4 h-4 shrink-0 text-nexora-text-secondary" aria-hidden />
        </button>
      </DropdownTrigger>
      <DropdownContent align="start">
        {active && <DropdownItem icon={<Check className="w-4 h-4" />}>{active.title}</DropdownItem>}
        {others.length > 0 && <DropdownSeparator />}
        {others.map((c) => (
          <DropdownItem key={c.id} onSelect={() => activate.mutate(c.id, {
            onSuccess: () => notify({ kind: 'success', title: `Switched to ${c.title}` }),
            onError: (e) => notify({ kind: 'error', title: 'Could not switch context', description: (e as Error).message }),
          })}>
            <span className="truncate">{c.title}</span>
          </DropdownItem>
        ))}
        <DropdownSeparator />
        <DropdownItem icon={<Plus className="w-4 h-4" />} onSelect={() => navigate('/onboarding?mode=new')}>{t('top.new_context')}</DropdownItem>
        <DropdownItem icon={<Settings2 className="w-4 h-4" />} onSelect={() => navigate('/settings/academics')}>{t('top.manage_contexts')}</DropdownItem>
      </DropdownContent>
    </DropdownMenu>
  );
}

function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { notify } = useToast();
  const save = useMutation({
    mutationFn: (lang: Language) => api.patch<MeWithContext>('/users/me', { ui_language: lang }),
    onMutate: (lang) => applyUiLanguage(lang),
    onSuccess: (data) => qc.setQueryData(keys.me, data),
    onError: (e) => notify({ kind: 'error', title: 'Language not saved', description: (e as Error).message }),
  });
  const current = LANGUAGES.find((l) => l.value === i18n.language) ?? LANGUAGES[0];
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <Button variant="ghost" size="sm" icon={<Globe className="w-4 h-4" aria-hidden />} aria-label={t('top.language')}>
          <span className="hidden sm:inline">{current.native}</span>
        </Button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>{t('top.language')}</DropdownLabel>
        {LANGUAGES.map((l) => (
          <DropdownItem key={l.value} onSelect={() => save.mutate(l.value)}
                        icon={l.value === current.value ? <Check className="w-4 h-4" /> : <span className="w-4" />}>
            {l.native} <span className="text-nexora-text-secondary">({l.label})</span>
          </DropdownItem>
        ))}
      </DropdownContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const me = useMeContext();
  const name = me.data?.profile.full_name || user?.email || '';
  const avatar = me.data?.profile.avatar_url;
  const initials = name.split(/[\s@]/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <button type="button" aria-label={t('top.account')}
                className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-nexora-surface-highlight text-xs font-semibold text-nexora-primary">
          {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : initials || <UserRound className="w-4 h-4" />}
        </button>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel><span className="block truncate max-w-[14rem]">{name}</span></DropdownLabel>
        <DropdownItem icon={<UserRound className="w-4 h-4" />} onSelect={() => navigate('/settings/account')}>{t('top.account')}</DropdownItem>
        <DropdownItem icon={<Settings2 className="w-4 h-4" />} onSelect={() => navigate('/settings/academics')}>{t('top.manage_contexts')}</DropdownItem>
        <DropdownSeparator />
        <DropdownItem tone="danger" icon={<LogOut className="w-4 h-4" />} onSelect={() => void signOut()}>{t('top.sign_out')}</DropdownItem>
      </DropdownContent>
    </DropdownMenu>
  );
}

function NotificationsMenu() {
  const { t } = useTranslation();
  // The notification store (relevance guard, processing results) arrives in 10R; until then the
  // menu truthfully shows an empty inbox.
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <IconButton label={t('top.notifications')}><Bell className="w-[18px] h-[18px]" aria-hidden /></IconButton>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>{t('top.notifications')}</DropdownLabel>
        <p className="px-3 pb-3 text-sm text-nexora-text-secondary">{t('top.no_notifications')}</p>
      </DropdownContent>
    </DropdownMenu>
  );
}

export function TopBar({ onOpenNav, onOpenPalette }: { onOpenNav: () => void; onOpenPalette: () => void }) {
  const { t } = useTranslation();
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-nexora-border bg-nexora-bg/90 px-4 backdrop-blur">
      <IconButton label={t('nav.open_menu')} className="lg:hidden" onClick={onOpenNav}>
        <MenuIcon className="w-5 h-5" aria-hidden />
      </IconButton>
      <ContextSwitcher />
      <button type="button" onClick={onOpenPalette}
              className="ml-auto hidden md:flex w-72 items-center gap-2 rounded-lg border border-nexora-border bg-white px-3 py-2
                         text-sm text-nexora-text-secondary hover:bg-nexora-surface-subtle">
        <Search className="w-4 h-4" aria-hidden />
        <span className="flex-1 text-left">{t('top.search')}</span>
        <kbd className="rounded border border-nexora-border px-1.5 text-[10px]">Ctrl K</kbd>
      </button>
      <IconButton label={t('top.search')} className="ml-auto md:hidden" onClick={onOpenPalette}>
        <Search className="w-[18px] h-[18px]" aria-hidden />
      </IconButton>
      <LanguageSwitcher />
      <NotificationsMenu />
      <UserMenu />
    </header>
  );
}
