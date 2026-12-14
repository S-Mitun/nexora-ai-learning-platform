import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';
import { NAV, type NavItem } from './nav';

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

function NavEntry({ item, compact, onNavigate }: { item: NavItem; compact?: boolean; onNavigate?: () => void }) {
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
        {compact && <span className="sr-only">{label}</span>}
      </NavLink>
    </li>
  );
}

/** The loop's pages, then "More". More is open while one of its pages is open, or when the student opened it. */
export function SidebarNav({ compact, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  return (
    <nav aria-label="Primary" className="flex-1 overflow-y-auto px-2 pb-4">
      {NAV.map((group) => {
        const inside = group.items.some((i) => i.path !== '/' && (pathname === i.path || pathname.startsWith(`${i.path}/`)));
        const open = !group.more || compact || more || inside;
        return (
          <div key={group.key} className="mt-3">
            {group.more && !compact && (
              <button type="button" aria-expanded={open} disabled={inside} onClick={() => setMore((v) => !v)}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-nexora-text-secondary hover:bg-white/70 disabled:hover:bg-transparent">
                {t(`nav.${group.key}`)}
                <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden />
              </button>
            )}
            {open && (
              <ul className="space-y-0.5">
                {group.items.map((item) => <NavEntry key={item.key} item={item} compact={compact} onNavigate={onNavigate} />)}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
