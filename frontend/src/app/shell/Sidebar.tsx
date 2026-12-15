import { Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen, Check } from 'lucide-react';
import { cn } from '../../lib/cn';
import { NAV, type NavItem } from './nav';
import { useSetupSteps } from './setup';

export function Brand({ compact }: { compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to="/" aria-label={t('nav.home')} className="flex items-center gap-2.5 px-4 h-16 shrink-0">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-nexora-primary text-white shadow-sm">
        <BookOpen className="w-[18px] h-[18px]" aria-hidden />
      </div>
      {!compact && (
        <div className="leading-tight">
          <p className="font-bold tracking-tight text-nexora-text-main">NEXORA</p>
          <p className="text-[11px] text-nexora-text-secondary">{t('app.tagline')}</p>
        </div>
      )}
    </Link>
  );
}

function NavEntry({ item, compact, done, onNavigate }: { item: NavItem; compact?: boolean; done?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const Icon = item.icon;
  const label = t(`nav.${item.key}`);
  return (
    <li>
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
        {done && <Check className="h-4 w-4 shrink-0 text-nexora-primary" role="img" aria-label={t('nav.done')} />}
        {compact && <span className="sr-only">{label}</span>}
      </NavLink>
    </li>
  );
}

/** The menu in the order a student works. The two set-up steps show a tick once they are done. */
export function SidebarNav({ compact, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const steps = useSetupSteps();
  const finished: Record<string, boolean> = { syllabus: steps.syllabus, files: steps.files };
  return (
    <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2 pb-4">
      {NAV.map((group) => (
        <div key={group.key} className="mt-3">
          {group.titled && !compact && (
            <p className="px-3 pb-1 text-xs font-medium text-nexora-text-secondary">{t(`nav.${group.key}`)}</p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => (
              <NavEntry key={item.key} item={item} compact={compact} done={finished[item.key]} onNavigate={onNavigate} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
