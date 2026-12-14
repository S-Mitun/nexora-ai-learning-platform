/** Virtual Labs hub (/labs): "Learn by trying and seeing" (docs/HUB_SPECIFICATIONS.md #7). The tabs are in tabs.ts. */
import { Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader, Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { LAB_TABS } from './tabs';

export function LabsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = LAB_TABS.find((x) => x.key === params.get('tab')) ?? LAB_TABS[0];
  return (
    <>
      <PageHeader title={t('nav.labs')} description={t('hubs.labs')} />
      <Tabs value={tab.key} onValueChange={(v) => setParams(v === LAB_TABS[0].key ? {} : { tab: v })}>
        {LAB_TABS.length > 1 && <TabsList label={t('nav.labs')}>{LAB_TABS.map((x) => <TabsTrigger key={x.key} value={x.key}>{t(x.label)}</TabsTrigger>)}</TabsList>}
        {LAB_TABS.map((x) => <TabsContent key={x.key} value={x.key}><Suspense fallback={<Skeleton className="h-64" />}><x.Component /></Suspense></TabsContent>)}
      </Tabs>
    </>
  );
}
