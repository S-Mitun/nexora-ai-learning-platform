import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen } from 'lucide-react';
import { cn } from '../../lib/cn';
import { NAV } from './nav';

export function Brand({ compact }: { compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2.5 px-4 h-16 shrink-0">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-nexora-primary text-white shadow-sm">
        <BookOpen className="w-[18px] h-[18px]" aria-hidden />
      </div>
      {!compact && (
        <div className="leading-tight">
          <p className="font-bold tracking-tight text-nexora-text-main">NEXORA</p>
          <p className="text-[11px] text-nexora-text-secondary">{t('app.tagline')}</p>
        </div>
      )}
    </div>
  );
}

export function SidebarNav({ compact, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2 pb-4">
      {NAV.map((group) => (
        <div key={group.key} className="mt-3">
          {!compact && (
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-nexora-text-secondary/80">
              {t(`nav.${group.key}`)}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const label = t(`nav.${item.key}`);
              return (
                <li key={item.key}>
                  <NavLink
                    to={item.path}
                    end={item.path === '/'}
                    onClick={onNavigate}
                    title={compact ? label : undefined}
                    className={({ isActive }) => cn(
                      'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                      compact && 'justify-center px-0',
                      isActive
                        ? 'bg-white text-nexora-primary font-medium shadow-card'
                        : 'text-nexora-text-main hover:bg-white/70',
                    )}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden />
                    {!compact && <span className="flex-1 truncate" title={label}>{label}</span>}
                    {!compact && !item.ready && (
                      <span className="rounded-full bg-nexora-surface-highlight px-1.5 py-0.5 text-[10px] text-nexora-text-secondary">
                        {t('nav.soon')}
                      </span>
                    )}
                    {compact && <span className="sr-only">{label}</span>}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
