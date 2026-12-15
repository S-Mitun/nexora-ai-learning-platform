/** Virtual Labs hub (/labs): "Learn by trying and seeing" (docs/HUB_SPECIFICATIONS.md #7). Section 1: the labs of the
 *  subject's syllabus topics (the tabs are in tabs.ts). Section 2: the tutor explains a lab step from the student's notes. */
import { Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { HubFrame } from '../../app/shell/HubFrame';
import { LabDoubts } from './SyllabusLabs';
import { LAB_TABS } from './tabs';

function FromSyllabus({ subjectId }: { subjectId: string }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = LAB_TABS.find((x) => x.key === params.get('tab')) ?? LAB_TABS[0];
  const choose = (v: string) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (v === LAB_TABS[0].key) next.delete('tab'); else next.set('tab', v);
    return next;
  });
  return (
    <Tabs value={tab.key} onValueChange={choose}>
      {LAB_TABS.length > 1 && <TabsList label={t('nav.labs')}>{LAB_TABS.map((x) => <TabsTrigger key={x.key} value={x.key}>{t(x.label)}</TabsTrigger>)}</TabsList>}
      {LAB_TABS.map((x) => <TabsContent key={x.key} value={x.key}><Suspense fallback={<Skeleton className="h-64" />}><x.Component subjectId={subjectId} /></Suspense></TabsContent>)}
    </Tabs>
  );
}

export function LabsPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="labs" title={t('nav.labs')} line={t('hubs.labs')}
              section1={(id) => <FromSyllabus subjectId={id} />} section2={(id) => <LabDoubts subjectId={id} />} />
  );
}
