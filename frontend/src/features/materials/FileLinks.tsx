/** The student's files on one topic, each opened at its page: "DS notes · page 4". Used where a hub shows which pages
 *  of the student's own notes go with a topic (Gap Map, Pathways, Progress). */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { MaterialKind } from '../../types';
import { fileLink } from './links';
import { KindIcon } from './parts';

export interface FileAt {
  material_id: string; title: string | null; kind?: MaterialKind | string | null; status?: string;
  location_kind?: string | null; location_from: number | null;
}

/** "title · page n" (or slide n), and the link status when it is not confirmed yet. */
export function useFileText() {
  const { t } = useTranslation();
  return (f: FileAt) => {
    const title = f.title || t('materials.untitled_file');
    const slide = f.location_kind === 'slide' || f.kind === 'pptx' || f.kind === 'ppt';
    const text = f.location_from ? t(slide ? 'materials.file_slide' : 'materials.file_page', { title, page: f.location_from }) : title;
    return f.status && f.status !== 'verified' ? `${text} · ${t(`materials.status_${f.status}`)}` : text;
  };
}

export function FileLinks({ files, empty }: { files: (FileAt & { key: string })[]; empty: string }) {
  const text = useFileText();
  if (!files.length) return <p className="text-xs text-nexora-text-secondary">{empty}</p>;
  return (
    <ul className="space-y-0.5">
      {files.map((f) => (
        <li key={f.key}>
          <Link to={fileLink(f.material_id, f.location_from)} className="inline-flex items-center gap-1.5 text-xs text-nexora-primary hover:underline">
            <KindIcon kind={(f.kind ?? 'pdf') as MaterialKind} className="h-3.5 w-3.5" />{text(f)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
