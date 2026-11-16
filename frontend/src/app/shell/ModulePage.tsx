import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Hammer } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '../../components/ui/primitives';
import { useMeContext } from '../../features/academics/hooks';
import type { NavItem } from './nav';

/**
 * Honest page for a module whose stage has not been built yet. It explains what the module will do
 * and never renders sample numbers or fake content.
 */
export function ModulePage({ item }: { item: NavItem }) {
  const { t } = useTranslation();
  const me = useMeContext();
  const Icon = item.icon;
  return (
    <>
      <PageHeader eyebrow={me.data?.active_context?.title} title={t(`nav.${item.key}`)} description={item.description} />
      <Card>
        <EmptyState
          icon={<Icon className="w-6 h-6" aria-hidden />}
          title={t('module.coming', { stage: item.stage })}
          description={t('module.coming_text')}
          action={
            <Link to="/settings/academics" className="inline-flex items-center gap-2 text-sm text-nexora-primary hover:underline">
              <Hammer className="w-4 h-4" aria-hidden /> {t('module.back_home')}
            </Link>
          }
        />
      </Card>
    </>
  );
}
