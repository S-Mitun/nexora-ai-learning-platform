/** "Where to study it": the exact pages of the student's materials that teach a topic, each with its reason. */
import { useTranslation } from 'react-i18next';
import { FileText, Search } from 'lucide-react';
import type { TopicKnowledge } from '../../types';
import { Button, Card, CardBody, CardHeader } from '../../components/ui/primitives';
import { HelpHint } from '../../components/ui/HelpHint';
import { useFindPages } from '../materials/hooks';
import { LinkCard } from './LinkCard';

export function WhereToStudy({ topicId, materials }: { topicId: string; materials: TopicKnowledge['materials'] }) {
  const { t } = useTranslation();
  const find = useFindPages(topicId);
  const waiting = materials.filter((m) => m.status === 'suggested' || m.status === 'needs_review').length;
  return (
    <Card className="print-break-avoid">
      <CardHeader icon={<FileText className="h-5 w-5" aria-hidden />} title={t('topic.where_to_study')} description={t('links.purpose')}
                  action={(
                    <Button size="sm" variant="secondary" className="no-print" loading={find.isPending}
                            icon={<Search className="h-3.5 w-3.5" aria-hidden />} onClick={() => find.mutate()}>
                      {t('links.find_pages')}
                    </Button>
                  )} />
      <CardBody className="space-y-3 pt-2 text-sm">
        {find.isPending && <p role="status" className="text-nexora-text-secondary">{t('links.finding')}</p>}
        {find.data && (
          <p role="status" className="text-nexora-text-secondary">
            {t('links.found_result', { materials: find.data.materials_checked, links: find.data.links_found })}
          </p>
        )}
        {waiting > 0 && <p className="font-medium text-nexora-warning">{t('links.waiting', { count: waiting })}</p>}
        {materials.length ? (
          <ul className="space-y-2">
            {materials.filter((m) => m.status !== 'rejected').map((m) => <LinkCard key={m.mapping_id} link={m} />)}
          </ul>
        ) : <p className="text-nexora-text-secondary">{t('links.none_yet')}</p>}
        <HelpHint title={t('links.how_title')} steps={[t('links.how_1'), t('links.how_2'), t('links.how_3')]} />
      </CardBody>
    </Card>
  );
}
