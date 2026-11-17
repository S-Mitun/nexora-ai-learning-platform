import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { DocumentPage, DocumentReading } from '../../types';

export const documentKeys = {
  reading: (materialId: string) => ['document', materialId] as const,
  page: (materialId: string, page: number) => ['document', materialId, 'page', page] as const,
};

/** What Nexora read in a material; polls while it is being read. */
export const useDocument = (materialId: string | null) =>
  useQuery({
    queryKey: documentKeys.reading(materialId ?? ''),
    queryFn: () => api.get<DocumentReading>(`/materials/${materialId}/document`),
    enabled: Boolean(materialId),
    refetchInterval: (q) => (q.state.data?.status === 'reading' ? 3000 : false),
  });

export const useDocumentPage = (materialId: string, page: number, enabled: boolean) =>
  useQuery({
    queryKey: documentKeys.page(materialId, page),
    queryFn: () => api.get<DocumentPage>(`/materials/${materialId}/document/pages/${page}`),
    enabled: enabled && page > 0,
  });

export function useReadAgain(materialId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ status: string }>(`/materials/${materialId}/document/read`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['document', materialId] }),
  });
}
