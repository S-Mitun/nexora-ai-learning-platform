/** 10R notifications inbox (top bar bell): off-topic files, links ready to confirm, work that could not finish. */
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Bell, Layers, Link2, XCircle } from 'lucide-react';
import { IconButton } from '../../components/ui/primitives';
import { DropdownContent, DropdownLabel, DropdownMenu, DropdownSeparator, DropdownTrigger } from '../../components/ui/overlays';
import { useMarkRead, useNotifications, type Notification } from './hooks';

const ICON: Record<string, JSX.Element> = {
  off_topic: <AlertTriangle className="h-4 w-4 text-nexora-warning" aria-hidden />,
  links_ready: <Link2 className="h-4 w-4 text-nexora-primary" aria-hidden />,
  job_failed: <XCircle className="h-4 w-4 text-nexora-danger" aria-hidden />,
  revision_due: <Layers className="h-4 w-4 text-nexora-primary" aria-hidden />,
};

export function NotificationsMenu() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const inbox = useNotifications();
  const mark = useMarkRead();
  const unread = inbox.data?.unread ?? 0;
  const items = inbox.data?.items ?? [];
  const open = (n: Notification) => {
    if (!n.read_at) mark.mutate(n.id);
    if (n.link) navigate(n.link);
  };
  return (
    <DropdownMenu>
      <DropdownTrigger asChild>
        <IconButton label={unread ? `${t('top.notifications')} (${t('inbox.unread', { count: unread })})` : t('top.notifications')}
                    className="relative">
          <Bell className="w-[18px] h-[18px]" aria-hidden />
          {unread > 0 && (
            <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-nexora-danger px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </IconButton>
      </DropdownTrigger>
      <DropdownContent align="end">
        <div className="flex items-center justify-between gap-4 pr-2">
          <DropdownLabel>{t('inbox.title')}</DropdownLabel>
          {unread > 0 && (
            <button type="button" className="text-xs text-nexora-primary hover:underline" onClick={() => mark.mutate('all')}>
              {t('inbox.mark_all')}
            </button>
          )}
        </div>
        <DropdownSeparator />
        {items.length === 0 ? <p className="px-3 pb-3 text-sm text-nexora-text-secondary">{t('inbox.empty')}</p> : (
          <ul className="max-h-96 w-[22rem] max-w-[90vw] overflow-y-auto">
            {items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n)}
                        className={`flex w-full gap-3 px-3 py-2 text-left hover:bg-nexora-surface-subtle ${n.read_at ? 'opacity-70' : ''}`}>
                  <span className="mt-0.5 shrink-0">{ICON[n.kind] ?? <Bell className="h-4 w-4" aria-hidden />}</span>
                  <span className="min-w-0">
                    <span className={`block text-sm ${n.read_at ? '' : 'font-semibold'} text-nexora-text-main`}>{n.title}</span>
                    <span className="block text-xs text-nexora-text-secondary">{n.body}</span>
                    <span className="block text-[11px] text-nexora-text-secondary">{new Date(n.created_at).toLocaleString(i18n.language)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DropdownContent>
    </DropdownMenu>
  );
}
