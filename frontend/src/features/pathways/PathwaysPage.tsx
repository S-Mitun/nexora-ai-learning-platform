/** Learning Pathways hub (/pathways): "What next, in what order?" (docs/HUB_SPECIFICATIONS.md #8). Holds the old Mind
 *  Maps hub since the U2 merge. The same tabs, limited to one subject, are the Pathways tab of a subject workspace. */
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { MapsTab } from '../maps/MapsTab';
import { TopicLinksTab } from '../maps/TopicLinksTab';
import { ExamTab } from './ExamPlanner';
import { MyPathsTab } from './MyPaths';
import { NextStepsList } from './NextSteps';
import { OrderTab } from './OrderTab';
import { useHubSubject } from '../subjects/hubSubject';

const TABS = ['next', 'order', 'maps', 'links', 'exam', 'mine'] as const;
type Tab = (typeof TABS)[number];

/** `param`: the query value that holds the open tab ("tab" in the hub, "view" inside a subject). */
function PathwaysTabs({ subjectId, param }: { subjectId?: string; param: 'tab' | 'view' }) {
  const { t } = useTranslation();
  const [hubSubject] = useHubSubject('pathways');
  const [params, setParams] = useSearchParams();
  const asked = params.get(param) ?? '';
  const tab: Tab = (TABS as readonly string[]).includes(asked) ? (asked as Tab) : params.get('map') ? 'maps' : 'next';
  const change = (value: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    n.set(param, value);
    for (const k of ['map', 'plan', 'topic']) n.delete(k); // what was open in the tab being left
    return n;
  }, { replace: true });
  return (
    <Tabs value={tab} onValueChange={change}>
      <TabsList label={t('nav.pathways')}>
        {TABS.map((k) => <TabsTrigger key={k} value={k}>{t(`pathways.tab_${k}`)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="next"><NextStepsList subjectId={subjectId} focus={hubSubject} /></TabsContent>
      <TabsContent value="order"><OrderTab subjectId={subjectId} /></TabsContent>
      <TabsContent value="maps"><MapsTab subjectId={subjectId} /></TabsContent>
      <TabsContent value="links"><TopicLinksTab subjectId={subjectId} /></TabsContent>
      <TabsContent value="exam"><ExamTab subjectId={subjectId} /></TabsContent>
      <TabsContent value="mine"><MyPathsTab subjectId={subjectId} /></TabsContent>
    </Tabs>
  );
}

export function PathwaysPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('nav.pathways')} />
      <PathwaysTabs param="tab" />
    </>
  );
}

/** Subject workspace › Pathways. */
export function SubjectPathways({ subjectId }: { subjectId: string }) {
  return <PathwaysTabs subjectId={subjectId} param="view" />;
}
