/** Shared Materials-hub pieces: kind icons, plain-language status, upload panel. */
import { useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FileImage, FileText, FileType2, Presentation, UploadCloud, type LucideIcon } from 'lucide-react';
import type { Material, MaterialKind } from '../../types';
import { Badge, Button, ProgressBar, Select } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { ApiException } from '../../lib/api';
import { useUpload } from './hooks';

const KIND_ICON: Record<MaterialKind, LucideIcon> = {
  pdf: FileText, docx: FileType2, doc: FileType2, pptx: Presentation, ppt: Presentation, image: FileImage, txt: FileText,
};

export function KindIcon({ kind, className }: { kind: MaterialKind; className?: string }) {
  const Icon = KIND_ICON[kind] ?? FileText;
  return <Icon className={cn('w-5 h-5 text-nexora-primary', className)} aria-hidden />;
}

/** Status in plain words (plain-language rule). */
export function StatusBadge({ material }: { material: Material }) {
  const { t } = useTranslation();
  if (material.deleted_at) return <Badge>{t('materials.in_trash')}</Badge>;
  if (material.status === 'needs_conversion') return <Badge tone="warning">{t('materials.status_needs_conversion')}</Badge>;
  if (material.status === 'failed') return <Badge tone="danger">{t('materials.status_failed')}</Badge>;
  if (material.status === 'ready') return <Badge tone="success">{t('materials.status_ready')}</Badge>;
  if (material.status === 'processing') return <Badge tone="primary">{t('materials.status_processing')}</Badge>;
  return <Badge>{t('materials.status_uploaded')}</Badge>;
}

export function MappingBadge({ material }: { material: Material }) {
  const { t } = useTranslation();
  const review = material.mappings.suggested + material.mappings.needs_review;
  if (review > 0) return <Badge tone="warning">{t('materials.needs_review', { count: review })}</Badge>;
  if (material.mappings.verified > 0) return <Badge tone="success">{t('materials.mapped_topics', { count: material.mappings.verified })}</Badge>;
  return <Badge>{t('materials.unmapped')}</Badge>;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface Item { id: string; name: string; progress: number; state: 'uploading' | 'done' | 'error'; message?: string }

export function UploadPanel({ subjects, defaultSubject, onUploaded }: {
  subjects: { id: string; name: string }[]; defaultSubject?: string; onUploaded?: (materialId: string) => void;
}) {
  const { t } = useTranslation();
  const upload = useUpload();
  const input = useRef<HTMLInputElement>(null);
  const [subject, setSubject] = useState(defaultSubject ?? '');
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);

  const set = (id: string, patch: Partial<Item>) => setItems((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const start = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const id = `${file.name}-${file.size}-${Date.now()}-${Math.random()}`;
      setItems((all): Item[] => [{ id, name: file.name, progress: 0, state: 'uploading' as const }, ...all].slice(0, 8));
      try {
        const res = await upload.mutateAsync({ file, subjectId: subject || undefined, onProgress: (p) => set(id, { progress: p }) });
        set(id, { state: 'done', progress: 1 });
        onUploaded?.(res.material.id);
      } catch (e) {
        const message = e instanceof ApiException ? e.message : t('materials.upload_failed');
        set(id, { state: 'error', message });
      }
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) void start(e.dataTransfer.files);
  };

  return (
    <div className="space-y-3">
      <div onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}
           className={cn('flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors',
             dragging ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white')}>
        <UploadCloud className="w-8 h-8 text-nexora-primary" aria-hidden />
        <p className="text-sm text-nexora-text-main">{t('materials.drop_here')}</p>
        <p className="text-xs text-nexora-text-secondary">{t('materials.types_hint')}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Select aria-label={t('materials.subject_for_upload')} className="w-56" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">{t('materials.no_subject_yet')}</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <input ref={input} type="file" multiple className="sr-only" aria-label={t('materials.choose_files')}
                 accept=".pdf,.docx,.pptx,.doc,.ppt,.png,.jpg,.jpeg,.webp,.txt,.md"
                 onChange={(e) => { if (e.target.files?.length) void start(e.target.files); e.target.value = ''; }} />
          <Button onClick={() => input.current?.click()}>{t('materials.choose_files')}</Button>
        </div>
      </div>
      {items.length > 0 && (
        <ul className="space-y-2" aria-live="polite">
          {items.map((it) => (
            <li key={it.id} className="rounded-xl border border-nexora-border bg-white px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{it.name}</span>
                <span className={cn('text-xs', it.state === 'error' ? 'text-nexora-danger' : 'text-nexora-text-secondary')}>
                  {it.state === 'uploading'
                    ? (it.progress >= 1 ? t('materials.saving_storage') : `${Math.round(it.progress * 100)}%`)
                    : it.state === 'done' ? t('materials.uploaded_ok') : t('materials.upload_failed')}
                </span>
              </div>
              {it.state === 'uploading' && <div className="mt-1"><ProgressBar value={it.progress * 100} label={it.name} /></div>}
              {it.message && <p className="mt-1 text-xs text-nexora-danger">{it.message}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
