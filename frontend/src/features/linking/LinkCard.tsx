/**
 * One link between a material and a syllabus topic, explained: how much the pages explain the topic (strength, in
 * words), exactly where (pages/slides), WHY Nexora links them (reason), the evidence it read (quotes, each opening the
 * material at that page) — and, for a suggestion, the student's decision (Confirm / Not this).
 */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Crosshair, Quote, X } from 'lucide-react';
import type { LinkEvidence, LinkStrength, MappingStatus, MaterialKind } from '../../types';
import { Badge, Button } from '../../components/ui/primitives';
import { Tooltip } from '../../components/ui/overlays';
import { KindIcon } from '../materials/parts';
import { useMappingActions } from '../materials/hooks';

export interface LinkView {
  mapping_id: string;
  material_id: string;
  title: string | null;
  kind?: MaterialKind | null;
  status: MappingStatus;
  method?: string | null;
  confidence?: number | null;
  location_kind: string;
  location_from: number | null;
  location_to: number | null;
  reason?: string | null;
  strength?: LinkStrength | null;
  evidence?: LinkEvidence[];
}

const STRENGTH_TONE: Record<LinkStrength, 'success' | 'primary' | 'neutral'> = { teaches: 'success', covers_part: 'primary', mentions: 'neutral' };

function span(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] - sorted[j] <= 2) j += 1;
    out.push(i === j ? `${sorted[i]}` : `${sorted[i]}–${sorted[j]}`);
    i = j;
  }
  return out.join(', ');
}

export function LinkCard({ link, heading }: { link: LinkView; heading?: string }) {
  const { t } = useTranslation();
  const { update } = useMappingActions(link.material_id);
  const slides = link.kind === 'pptx' || link.kind === 'ppt' || link.location_kind === 'slide';
  const unit = t(slides ? 'materials.slide_short' : 'materials.page_short');
  const evidence = link.evidence ?? [];
  const whole = link.location_kind === 'whole' || link.location_kind === 'document' || link.location_from == null;
  const where = whole ? t('materials.whole_document')
    : `${unit} ${link.location_from}${link.location_to && link.location_to !== link.location_from ? `–${link.location_to}` : ''}`;
  const found = evidence.map((e) => e.page);
  const first = link.location_from ?? found[0];
  const confidence = link.confidence == null ? null : link.confidence >= 0.85 ? 'high' : link.confidence >= 0.6 ? 'medium' : 'low';
  const open = (p?: number, view?: 'read') => `/materials?open=${link.material_id}${p ? `&page=${p}` : ''}${view ? `&view=${view}` : ''}`;

  return (
    <li className="rounded-xl border border-nexora-border bg-white p-3" data-testid="link-card">
      <div className="flex flex-wrap items-start gap-2">
        {link.kind && <KindIcon kind={link.kind} className="mt-0.5 h-4 w-4" />}
        <span className="min-w-0 flex-1">
          <Link className="font-medium text-nexora-primary hover:underline" to={open(first)}>{heading ?? link.title}</Link>
          <span className="block text-xs text-nexora-text-secondary">
            {where}
            {whole && found.length > 0 && <> · {t('links.found_on', { unit, pages: span(found) })}</>}
          </span>
        </span>
        {link.strength && <Badge tone={STRENGTH_TONE[link.strength]}>{t(`links.strength_${link.strength}`)}</Badge>}
        <Badge tone={link.status === 'verified' ? 'success' : 'warning'}>{t(`links.status_${link.status}`)}</Badge>
      </div>

      {link.reason && (
        <p className="mt-2 text-sm text-nexora-text-main">
          <span className="font-medium">{t('links.why')}</span> {link.reason}
          {confidence && (
            <Tooltip content={t('links.confidence_tip', { value: Math.round((link.confidence ?? 0) * 100) })}>
              <span tabIndex={0} className="ml-1 text-xs text-nexora-text-secondary">({t(`links.confidence_${confidence}`)})</span>
            </Tooltip>
          )}
        </p>
      )}

      {evidence.length > 0 && (
        <ul className="mt-2 space-y-1">
          {evidence.filter((e) => e.quote).slice(0, 3).map((e) => (
            <li key={e.page} className="flex gap-2 text-xs text-nexora-text-secondary">
              <Quote className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              <span className="min-w-0">
                <Link className="font-medium text-nexora-primary hover:underline" to={open(e.page)}>{unit} {e.page}</Link>
                {' · '}<Link className="hover:underline" to={open(e.page, 'read')}>{t('links.read_text')}</Link>
                {' — '}“{e.quote}”
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 flex flex-wrap gap-2">
        {(link.status === 'suggested' || link.status === 'needs_review') && (
          <>
            <Button size="sm" variant="secondary" icon={<Check className="h-3.5 w-3.5" aria-hidden />} loading={update.isPending}
                    onClick={() => update.mutate({ id: link.mapping_id, status: 'verified' })}>{t('links.confirm')}</Button>
            <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" aria-hidden />}
                    onClick={() => update.mutate({ id: link.mapping_id, status: 'rejected' })}>{t('links.not_this')}</Button>
          </>
        )}
        {whole && found.length > 0 && link.status === 'verified' && (
          <Button size="sm" variant="ghost" icon={<Crosshair className="h-3.5 w-3.5" aria-hidden />}
                  onClick={() => update.mutate({ id: link.mapping_id, location_kind: slides ? 'slide' : 'page',
                    location_from: Math.min(...found), location_to: Math.max(...found) })}>
            {t('links.use_pages', { unit, pages: `${Math.min(...found)}–${Math.max(...found)}` })}
          </Button>
        )}
      </div>
    </li>
  );
}
