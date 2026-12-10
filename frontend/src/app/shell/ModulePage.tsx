import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '../../components/ui/primitives';
import { useMeContext } from '../../features/academics/hooks';
import type { NavItem } from './nav';

/**
 * A hub that is not ready yet: what it will do, in one line — never sample numbers or fake content.
 */
export function ModulePage({ item }: { item: NavItem }) {
  const { t } = useTranslation();
  const me = useMeContext();
  const Icon = item.icon;
  return (
    <>
      <PageHeader eyebrow={me.data?.active_context?.title} title={t(`nav.${item.key}`)} description={t(`hubs.${item.key}`, { defaultValue: item.description })} />
      <Card>
        <EmptyState
          icon={<Icon className="w-6 h-6" aria-hidden />}
          title={t('module.coming')}
          description={t('module.coming_text')}
          action={
            <Link to="/" className="inline-flex items-center gap-2 text-sm text-nexora-primary hover:underline">
              <ArrowLeft className="w-4 h-4" aria-hidden /> {t('module.back_home')}
            </Link>
          }
        />
      </Card>
    </>
  );
}
