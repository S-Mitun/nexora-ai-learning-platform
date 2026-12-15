import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadWithProgress } from '../../lib/api';
import type { LinkSuggestionSummary, MaterialDetail, Material, MaterialsOverview, SyllabusCompare, TopicCoverage, TopicMapping } from '../../types';

export type LibraryView = 'all' | 'unmapped' | 'trash' | 'no_subject';

export const materialKeys = {
  all: ['materials'] as const,
  list: (f: Record<string, string | undefined>) => ['materials', 'list', f] as const,
  detail: (id: string) => ['materials', 'detail', id] as const,
  review: ['materials', 'review'] as const,
  overview: ['materials', 'overview'] as const,
  coverage: (subjectId: string) => ['materials', 'coverage', subjectId] as const,
};

export function useLibrary(view: LibraryView, subjectId?: string, q?: string) {
  const params = new URLSearchParams({ view });
  if (subjectId) params.set('subject_id', subjectId);
  if (q?.trim()) params.set('q', q.trim());
  return useQuery({
    // an empty search is the same list as no search (one request, one cache entry)
    queryKey: materialKeys.list({ view, subjectId, q: q?.trim() || undefined }),
    queryFn: () => api.get<{ items: Material[]; overview: MaterialsOverview }>(`/materials?${params.toString()}`),
    refetchInterval: (query) => (query.state.data?.items?.some(settling) ? SETTLE_POLL_MS : false),
  });
}

const SETTLE_POLL_MS = 4000;

/** A new upload is read, checked and linked in the background over a minute or two. Until then the list asks again
 * every few seconds — before, it kept showing "Uploaded · Not linked yet" until a reload (2026-12-06 in-app test).
 * Only recent uploads count, so a file whose processing never finishes does not keep the page asking for ever. */
export function settling(m: Material, now = Date.now()): boolean {
  const age = now - Date.parse(m.created_at);
  if (m.deleted_at || !(age < 15 * 60_000)) return false;
  if (m.status === 'uploaded' || m.status === 'processing') return true;
  const linked = Object.values(m.mappings ?? {}).some((n) => n > 0);  // suggested, to review or confirmed
  return m.status === 'ready' && !linked && m.link_mode !== 'manual' && age < 3 * 60_000;  // link suggestions coming
}

export interface InsideHit {
  material_id: string; title: string | null; kind: string | null; page_from: number; page_to: number; text: string;
  topic_ids: string[]; confirmed_topic_ids: string[]; match: 'both' | 'meaning' | 'words'; score: number | null;
}
export interface InsideSearch {
  results: InsideHit[]; scope: string; widened: boolean; evidence: 'strong' | 'some' | 'none'; notes: string[]; terms: string[];
}

/** 12R: passages inside the student's files (words + meaning), optionally within one subject. */
export function useInsideSearch(q: string, subjectId?: string) {
  const query = q.trim();
  const params = new URLSearchParams({ q: query, k: '8' });
  if (subjectId) { params.set('subject_id', subjectId); params.set('scope', 'subject'); }
  return useQuery({
    queryKey: ['materials', 'inside', query, subjectId ?? ''],
    queryFn: () => api.get<InsideSearch>(`/search?${params.toString()}`),
    enabled: query.length >= 3,
    staleTime: 60_000,
  });
}

export const useMaterialsOverview = () =>
  useQuery({ queryKey: materialKeys.overview, queryFn: () => api.get<MaterialsOverview>('/materials/overview') });

export const useMaterial = (id: string | null) =>
  useQuery({ queryKey: materialKeys.detail(id ?? ''), queryFn: () => api.get<MaterialDetail>(`/materials/${id}`), enabled: Boolean(id) });

export const useReviewQueue = () =>
  useQuery({ queryKey: materialKeys.review, queryFn: () => api.get<TopicMapping[]>('/materials/review') });

export const useCoverage = (subjectId: string | null) =>
  useQuery({
    queryKey: materialKeys.coverage(subjectId ?? ''),
    queryFn: () => api.get<TopicCoverage>(`/subjects/${subjectId}/coverage`),
    enabled: Boolean(subjectId),
  });

export const useCompare = (subjectId: string | null, base: string | null, target: string | null) =>
  useQuery({
    queryKey: ['curriculum', 'compare', subjectId, base, target],
    queryFn: () => api.get<SyllabusCompare>(`/subjects/${subjectId}/syllabus/compare?base=${base}&target=${target}`),
    enabled: Boolean(subjectId && base && target && base !== target),
  });

/** Everything that shows materials, coverage or activity must refresh after a change. */
function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: materialKeys.all });
    void qc.invalidateQueries({ queryKey: ['workspace'] });
    void qc.invalidateQueries({ queryKey: ['curriculum'] });
    void qc.invalidateQueries({ queryKey: ['topic-knowledge'] });
  };
}

/** Nexora looks through the material for the topics it really teaches (suggestions you confirm). */
export function useSuggestLinks(materialId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => api.post<MaterialDetail & { suggestion: LinkSuggestionSummary }>(`/materials/${materialId}/links/suggest`, {}),
    onSuccess: invalidate,
  });
}

/** Look through every material of the topic's subject for the exact pages that teach it. */
export function useFindPages(topicId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => api.post<{ materials_checked: number; links_found: number }>(`/syllabus/topics/${topicId}/find-pages`, {}),
    onSuccess: invalidate,
  });
}

export function useUpload() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ file, subjectId, title, onProgress }: { file: File; subjectId?: string; title?: string;
      onProgress?: (f: number) => void }) => {
      const form = new FormData();
      form.append('file', file);
      if (subjectId) form.append('subject_id', subjectId);
      if (title) form.append('title', title);
      return uploadWithProgress<MaterialDetail>('/materials', form, onProgress);
    },
    onSuccess: invalidate,
  });
}

export function useAddVersion(materialId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ file, onProgress }: { file: File; onProgress?: (f: number) => void }) => {
      const form = new FormData();
      form.append('file', file);
      return uploadWithProgress<MaterialDetail>(`/materials/${materialId}/versions`, form, onProgress);
    },
    onSuccess: invalidate,
  });
}

export function useMaterialAction() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'trash' | 'restore' | 'purge' }): Promise<void> => {
      if (action === 'trash') await api.del<MaterialDetail>(`/materials/${id}`);
      else if (action === 'restore') await api.post<MaterialDetail>(`/materials/${id}/restore`);
      else await api.del<void>(`/materials/${id}/permanent?confirm=DELETE`);
    },
    onSuccess: invalidate,
  });
}

export function useUpdateMaterial(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: { title?: string; description?: string | null; subject_id?: string | null; link_mode?: 'suggest' | 'manual' }) =>
      api.patch<MaterialDetail>(`/materials/${id}`, body),
    onSuccess: invalidate,
  });
}

export function useMappingActions(materialId?: string) {
  const invalidate = useInvalidate();
  const add = useMutation({
    mutationFn: (body: { topic_id: string; location_kind: 'page' | 'slide' | 'whole'; location_from?: number | null;
      location_to?: number | null }) => api.post<MaterialDetail>(`/materials/${materialId}/mappings`, body),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; status?: 'verified' | 'rejected'; location_from?: number | null;
      location_to?: number | null; location_kind?: 'page' | 'slide' | 'whole' }) =>
      api.patch<MaterialDetail>(`/materials/mappings/${id}`, body),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del<MaterialDetail>(`/materials/mappings/${id}`),
    onSuccess: invalidate,
  });
  return { add, update, remove };
}

export interface FileLink {
  url: string; mime: string;
  /** The exact view of PowerPoint/Word files (a PDF made on the server); null for other kinds. */
  rendition?: { status: 'missing' | 'pending' | 'ready' | 'failed' | 'unavailable'; url: string | null; available: boolean;
    /** slide pictures of the exact view (decks) */ slides?: number } | null;
}

/** A short-lived private link to the file. `record: false` checks without counting as "opened" (no activity entry). */
export async function openMaterialFile(id: string, page?: number, versionId?: string,
  opts: { record?: boolean } = {}): Promise<FileLink> {
  const q = new URLSearchParams();
  if (page) q.set('page', String(page));
  if (versionId) q.set('version_id', versionId);
  if (opts.record === false) q.set('record', 'false');
  return api.get<FileLink>(`/materials/${id}/file?${q.toString()}`);
}
