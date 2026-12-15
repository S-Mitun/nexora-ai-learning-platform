/** Accessible overlay & interactive primitives built on Radix (focus trapping, ARIA, keyboard). */
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

// ---------------------------------------------------------------------------------- Dialog
export function Dialog({ open, onOpenChange, title, description, children, footer, wide, size }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: ReactNode; description?: ReactNode;
  children?: ReactNode; footer?: ReactNode; wide?: boolean; size?: 'xl';
}) {
  const { t } = useTranslation();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#17324D]/30 animate-fade-in" />
        <DialogPrimitive.Content
          className={cn('fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2',
            'rounded-2xl bg-white shadow-pop border border-nexora-border p-6 animate-fade-in focus:outline-none',
            size === 'xl' ? 'max-w-5xl max-h-[92vh] overflow-y-auto' : wide ? 'max-w-2xl' : 'max-w-md')}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <DialogPrimitive.Title className="text-lg font-semibold text-nexora-text-main">{title}</DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-sm text-nexora-text-secondary">{description}</DialogPrimitive.Description>
              ) : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close aria-label={t('common.close')} className="rounded-lg p-1 text-nexora-text-secondary hover:bg-nexora-surface-secondary">
              <X className="w-4 h-4" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          {children && <div className="mt-4">{children}</div>}
          {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Left-side drawer (mobile navigation). */
export function Drawer({ open, onOpenChange, title, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#17324D]/30 animate-fade-in" />
        <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-nexora-surface-secondary shadow-pop animate-slide-in focus:outline-none">
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// ---------------------------------------------------------------------------------- Menu
export const DropdownMenu = Menu.Root;
export const DropdownTrigger = Menu.Trigger;

export function DropdownContent({ children, align = 'end' }: { children: ReactNode; align?: 'start' | 'end' }) {
  return (
    <Menu.Portal>
      <Menu.Content align={align} sideOffset={6}
                    className="z-50 min-w-[14rem] rounded-xl border border-nexora-border bg-white p-1 shadow-pop animate-fade-in">
        {children}
      </Menu.Content>
    </Menu.Portal>
  );
}

export function DropdownItem({ children, onSelect, icon, tone }: {
  children: ReactNode; onSelect?: () => void; icon?: ReactNode; tone?: 'danger';
}) {
  return (
    <Menu.Item onSelect={onSelect}
               className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none',
                 'data-[highlighted]:bg-nexora-surface-secondary',
                 tone === 'danger' ? 'text-nexora-danger' : 'text-nexora-text-main')}>
      {icon && <span className="text-nexora-text-secondary">{icon}</span>}
      {children}
    </Menu.Item>
  );
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return <Menu.Label className="px-3 pb-1 pt-2 text-xs font-medium text-nexora-text-secondary">{children}</Menu.Label>;
}

export function DropdownSeparator() {
  return <Menu.Separator className="my-1 h-px bg-nexora-border" />;
}

// ---------------------------------------------------------------------------------- Tooltip
export const TooltipProvider = TooltipPrimitive.Provider;

export function Tooltip({ content, children }: { content: ReactNode; children: ReactNode }) {
  return (
    <TooltipPrimitive.Root delayDuration={300}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content sideOffset={6}
                                  className="z-50 rounded-lg bg-nexora-text-main px-2 py-1 text-xs text-white shadow-pop">
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

// ---------------------------------------------------------------------------------- Tabs
export const Tabs = TabsPrimitive.Root;

export function TabsList({ children, label }: { children: ReactNode; label: string }) {
  return (
    <TabsPrimitive.List aria-label={label} className="flex gap-1 border-b border-nexora-border mb-5 overflow-x-auto">
      {children}
    </TabsPrimitive.List>
  );
}

export function TabsTrigger({ value, children }: { value: string; children: ReactNode }) {
  return (
    <TabsPrimitive.Trigger value={value}
                           className="whitespace-nowrap border-b-2 border-transparent px-3 py-2 min-h-[44px] text-sm text-nexora-text-secondary
                                      data-[state=active]:border-nexora-primary data-[state=active]:text-nexora-primary
                                      hover:text-nexora-text-main">
      {children}
    </TabsPrimitive.Trigger>
  );
}

export const TabsContent = TabsPrimitive.Content;

// ---------------------------------------------------------------------------------- Switch
export function Switch({ checked, onCheckedChange, label, disabled, id }: {
  checked: boolean; onCheckedChange: (value: boolean) => void; label: string; disabled?: boolean; id?: string;
}) {
  return (
    <SwitchPrimitive.Root id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-label={label}
                          className="relative h-6 w-11 shrink-0 rounded-full bg-nexora-border transition-colors
                                     data-[state=checked]:bg-nexora-primary disabled:opacity-50">
      <SwitchPrimitive.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition-transform
                                        data-[state=checked]:translate-x-[1.375rem]" />
    </SwitchPrimitive.Root>
  );
}
