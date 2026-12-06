import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type {
  AcademicContext, Catalog, CatalogSubjects, LearningPreferences, MeWithContext, SyllabusLookup,
} from '../../types';

export const keys = {
  me: ['me'] as const,
  catalog: ['academics', 'catalog'] as const,
  subjects: (p: Record<string, string | number | undefined>) => ['academics', 'catalog-subjects', p] as const,
  contexts: ['academics', 'contexts'] as const,
  preferences: ['preferences'] as const,
};

export const useMeContext = () =>
  useQuery({ queryKey: keys.me, queryFn: () => api.get<MeWithContext>('/users/me') });

export const useCatalog = () =>
  useQuery({ queryKey: keys.catalog, queryFn: () => api.get<Catalog>('/academics/catalog'), staleTime: 3_600_000 });

export function useCatalogSubjects(params: {
  programme_id?: string; curriculum_id?: string; department_id?: string; stream?: string; term?: number;
}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') search.set(k, String(v));
  });
  return useQuery({
    queryKey: keys.subjects(params),
    queryFn: () => api.get<CatalogSubjects>(`/academics/catalog/subjects?${search.toString()}`),
    enabled: Boolean(params.programme_id),
  });
}

/** Find the official subject list on the web (for anything without a verified list); the student ticks what applies. */
export const useSyllabusLookup = () =>
  useMutation({
    mutationFn: (body: { curriculum: string; programme?: string; department?: string; stream?: string;
      term?: string; regulation?: string }) => api.post<SyllabusLookup>('/academics/catalog/lookup', body),
  });

export const useContexts = () =>
  useQuery({ queryKey: keys.contexts, queryFn: () => api.get<AcademicContext[]>('/academics/contexts') });

export const usePreferences = () =>
  useQuery({ queryKey: keys.preferences, queryFn: () => api.get<LearningPreferences>('/users/me/preferences') });

/** Any change to contexts invalidates everything scoped to the active workspace. */
function useWorkspaceInvalidation() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'academics' || q.queryKey[1] === 'contexts' });
}

export function useContextAction(action: 'activate' | 'archive' | 'restore') {
  const invalidate = useWorkspaceInvalidation();
  return useMutation({
    mutationFn: (id: string) => api.post<AcademicContext>(`/academics/contexts/${id}/${action}`),
    onSuccess: invalidate,
  });
}

export function useSavePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prefs: LearningPreferences) => api.put<LearningPreferences>('/users/me/preferences', prefs),
    onSuccess: (data) => qc.setQueryData(keys.preferences, data),
  });
}

export function useCreateContext() {
  const invalidate = useWorkspaceInvalidation();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<AcademicContext>('/academics/contexts', body),
    onSuccess: invalidate,
  });
}
