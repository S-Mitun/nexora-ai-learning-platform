import { Command } from 'cmdk';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus, Repeat } from 'lucide-react';
import { NAV_ITEMS } from './nav';
import { useContextAction, useContexts } from '../../features/academics/hooks';

const ITEM = 'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-nexora-text-main ' +
  'data-[selected=true]:bg-nexora-surface-secondary';
const GROUP = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 ' +
  '[&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-nexora-text-secondary';

/** Ctrl/Cmd+K: jump to any module, switch academic context, start a new context. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const contexts = useContexts();
  const activate = useContextAction('activate');
  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#17324D]/30 animate-fade-in" />
        <DialogPrimitive.Content className="fixed left-1/2 top-[15vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2
                                            overflow-hidden rounded-2xl border border-nexora-border bg-white shadow-pop focus:outline-none">
          <DialogPrimitive.Title className="sr-only">{t('top.search')}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{t('palette.placeholder')}</DialogPrimitive.Description>
          <Command label={t('top.search')} loop>
            <Command.Input autoFocus placeholder={t('palette.placeholder')}
                           className="w-full border-b border-nexora-border px-4 py-3 text-sm outline-none placeholder:text-nexora-text-secondary" />
            <Command.List className="max-h-80 overflow-y-auto p-2">
              <Command.Empty className="px-3 py-6 text-center text-sm text-nexora-text-secondary">{t('palette.empty')}</Command.Empty>
              <Command.Group heading={t('palette.pages')} className={GROUP}>
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Command.Item key={item.key} value={`${t(`nav.${item.key}`)} ${item.key} ${item.description}`}
                                  onSelect={() => go(item.path)} className={ITEM}>
                      <Icon className="w-4 h-4 text-nexora-primary" aria-hidden />
                      <span className="flex-1">{t(`nav.${item.key}`)}</span>
                      {!item.ready && <span className="text-[10px] text-nexora-text-secondary">{t('nav.soon')}</span>}
                    </Command.Item>
                  );
                })}
              </Command.Group>
              {(contexts.data?.filter((c) => !c.is_active && !c.archived_at).length ?? 0) > 0 && (
                <Command.Group heading={t('palette.contexts')} className={GROUP}>
                  {contexts.data!.filter((c) => !c.is_active && !c.archived_at).map((c) => (
                    <Command.Item key={c.id} value={`context ${c.title}`} className={ITEM}
                                  onSelect={() => { activate.mutate(c.id); onOpenChange(false); }}>
                      <Repeat className="w-4 h-4 text-nexora-primary" aria-hidden /> {c.title}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading={t('palette.actions')} className={GROUP}>
                <Command.Item value="new academic context" onSelect={() => go('/onboarding?mode=new')} className={ITEM}>
                  <Plus className="w-4 h-4 text-nexora-primary" aria-hidden /> {t('top.new_context')}
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
