import { NavLink, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { PageHeader } from '../../components/ui/primitives';

const TABS = [
  { to: '/settings/account', key: 'settings.account' },
  { to: '/settings/academics', key: 'settings.contexts' },
  { to: '/settings/appearance', key: 'settings.appearance' },
  { to: '/settings/notifications', key: 'settings.notifications' },
  { to: '/settings/security', key: 'settings.security' },
  { to: '/settings/data', key: 'settings.data' },
];

export function SettingsPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('settings.title')} description={t('settings.subtitle')} />
      <nav aria-label={t('settings.title')} className="mb-6 flex gap-1 border-b border-nexora-border overflow-x-auto">
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to}
                   className={({ isActive }) => cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm',
                     isActive ? 'border-nexora-primary text-nexora-primary font-medium'
                       : 'border-transparent text-nexora-text-secondary hover:text-nexora-text-main')}>
            {t(tab.key)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
