/** Learning Pathways hub (/pathways): "What next, in what order?" (docs/HUB_SPECIFICATIONS.md #8). Holds the old Mind
 *  Maps hub since the U2 merge. Section 1: what next, the syllabus order, mind maps, what comes first, the exam plan and
 *  own pathways. Section 2: for each step the pages of the student's notes, and the two parts that read those pages
 *  (more ideas for a map idea, what comes first found in the files). The Section 1 tabs, limited to one subject, are
 *  the Pathways tab of a subject workspace. */
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlays';
import { HubFrame, type Section } from '../../app/shell/HubFrame';
import { MapsTab } from '../maps/MapsTab';
import { TopicLinksTab } from '../maps/TopicLinksTab';
import { ExamTab } from './ExamPlanner';
import { MyPathsTab } from './MyPaths';
import { NextStepsList } from './NextSteps';
import { OrderTab } from './OrderTab';
import { StepPages } from './StepPages';

const TABS: Record<Section, readonly string[]> = {
  1: ['next', 'order', 'maps', 'links', 'exam', 'mine'],
  2: ['pages', 'maps', 'links'],
};

/** `param`: the query value that holds the open tab ("tab" in the hub, "view" inside a subject).
 *  `course`: "What next" looks across the whole course, the hub's subject first (the hub); else only this subject. */
function PathwaysTabs({ subjectId, param, section, course }: { subjectId: string; param: 'tab' | 'view'; section: Section; course?: boolean }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tabs = TABS[section];
  const asked = params.get(param) ?? '';
  const tab = tabs.includes(asked) ? asked : params.get('map') ? 'maps' : tabs[0];
  const change = (value: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    n.set(param, value);
    for (const k of ['map', 'plan', 'topic']) n.delete(k); // what was open in the tab being left
    return n;
  }, { replace: true });
  return (
    <Tabs value={tab} onValueChange={change}>
      <TabsList label={t('nav.pathways')}>
        {tabs.map((k) => <TabsTrigger key={k} value={k}>{t(`pathways.tab_${k}`)}</TabsTrigger>)}
      </TabsList>
      {section === 1 ? (
        <>
          <TabsContent value="next"><NextStepsList subjectId={course ? undefined : subjectId} focus={subjectId} /></TabsContent>
          <TabsContent value="order"><OrderTab subjectId={subjectId} /></TabsContent>
          <TabsContent value="maps"><MapsTab subjectId={subjectId} /></TabsContent>
          <TabsContent value="links"><TopicLinksTab subjectId={subjectId} /></TabsContent>
          <TabsContent value="exam"><ExamTab subjectId={subjectId} /></TabsContent>
          <TabsContent value="mine"><MyPathsTab subjectId={subjectId} /></TabsContent>
        </>
      ) : (
        <>
          <TabsContent value="pages"><StepPages subjectId={subjectId} /></TabsContent>
          <TabsContent value="maps"><MapsTab subjectId={subjectId} expand /></TabsContent>
          <TabsContent value="links"><TopicLinksTab subjectId={subjectId} find /></TabsContent>
        </>
      )}
    </Tabs>
  );
}

export function PathwaysPage() {
  const { t } = useTranslation();
  return (
    <HubFrame hub="pathways" title={t('nav.pathways')} line={t('hubs.pathways')}
              section1={(id) => <PathwaysTabs key={id} subjectId={id} param="tab" section={1} course />}
              section2={(id) => <PathwaysTabs key={id} subjectId={id} param="tab" section={2} />} />
  );
}

/** Subject workspace › Pathways (Section 1 only: nothing here reads the student's own pages). */
export function SubjectPathways({ subjectId }: { subjectId: string }) {
  return <PathwaysTabs subjectId={subjectId} param="view" section={1} />;
}
