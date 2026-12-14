/** Data of the derivation and number checker (25R, Labs) and the formula sheet (25R, Notes). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiException } from '../../lib/api';

export type Assume = 'any' | 'positive' | 'not_zero' | 'whole';
export type Words = Record<string, 'one' | 'split'>;
export interface Sides { left: string; right: string }
export interface StepRow {
  no: number; text: string; read: string | null; result: 'start' | 'follows' | 'fails' | 'unsure';
  reason?: string; code?: string; detail?: string | null; note?: string; tested?: number;
  conditions: { kind: 'nonzero' | 'positive' | 'not_negative'; text: string }[];
  example?: { values: Record<string, string>; now: Sides[]; before: { line: string; sides: Sides[] }[] };
}
export interface StepsResult {
  id?: string | null; lines: StepRow[]; names: string[]; all_follow: boolean;
  givens: { no: number; text: string; read: string | null; code: string | null; detail: string | null }[];
}
export interface StepsInput { lines: string[]; givens: string[]; assume: Record<string, Assume>; words: Words }
export interface GivenValue { symbol: string; value: string; unit: string; exact: boolean }
export interface NumberInput { formula: string; values: GivenValue[]; answer: string; unit: string }
export interface NumberResult {
  id?: string | null; asked: string;
  value: { status: 'right' | 'close' | 'wrong'; right: string; in: string; slip?: string | null };
  unit: { status: 'ok' | 'missing' | 'wrong' | 'not_given' | 'formula_wrong'; wanted?: string; yours?: string; missing?: string[];
    where?: string; left?: string; right?: string; code?: string };
  figures: { status: 'ok' | 'too_few' | 'too_many' | 'not_needed'; yours: [number, number]; wanted: [number, number] | null };
  work: { formula: string; latex: string; result: string; result_unit: string; celsius: string[];
    values: { symbol: string; given: string; si: string; si_unit: string }[] };
}
export interface CheckRow { id: string; kind: 'steps' | 'number'; title: string; created_at: string }
export type SavedCheck = CheckRow & (
  { kind: 'steps'; input: StepsInput; result: StepsResult } | { kind: 'number'; input: NumberInput; result: NumberResult });

export interface UnitCheck {
  status: 'match' | 'mismatch' | 'not_given' | 'not_readable' | 'bad_unit'; left?: string; right?: string; missing?: string[];
  code?: string; detail?: string; symbol?: string;
}
export interface FormulaSymbol { symbol: string; meaning: string; unit: string }
export interface FormulaRow {
  id: string; subject_id: string | null; topic_id: string | null; name: string; formula: string; latex: string | null; words: Words;
  symbols: FormulaSymbol[]; units: UnitCheck; origin: 'page' | 'mine'; material_id: string | null; page_no: number | null;
  page_text: string | null; file: string | null; created_at: string;
}
export interface Reading {
  read: string | null; latex: string | null; names: string[]; error: { code: string; detail: string } | null; ask: string | null;
}
export interface FoundFormula extends Reading { text: string; pages: { material_id: string; page_no: number; file: string | null }[] }
export interface FormulaBody {
  formula: string; name: string; subject_id: string | null; symbols: FormulaSymbol[]; words: Words;
  material_id?: string; page_no?: number; page_text?: string;
}

const keys = {
  history: ['checker', 'history'] as const,
  formulas: (subject: string) => ['formulas', 'list', subject] as const,
  found: (subject: string, offset: number) => ['formulas', 'found', subject, offset] as const,
};

export const useCheckHistory = () =>
  useQuery({ queryKey: keys.history, queryFn: () => api.get<{ checks: CheckRow[] }>('/checker/history') });

export function useChecker() {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: keys.history });
  return {
    steps: useMutation({
      mutationFn: (body: StepsInput & { subject_id?: string | null }) => api.post<StepsResult>('/checker/steps', body), onSuccess: refresh,
    }),
    number: useMutation({
      mutationFn: (body: NumberInput & { subject_id?: string | null }) => api.post<NumberResult>('/checker/number', body), onSuccess: refresh,
    }),
    open: useMutation({ mutationFn: (id: string) => api.get<{ check: SavedCheck }>(`/checker/history/${id}`) }),
    remove: useMutation({ mutationFn: (id: string) => api.del<void>(`/checker/history/${id}`), onSuccess: refresh }),
  };
}

export const previewFormula = (body: { formula: string; symbols?: FormulaSymbol[]; words?: Words }) =>
  api.post<Reading & { units: UnitCheck }>('/formulas/preview', body);

export const useFormulas = (subjectId: string) =>
  useQuery({
    queryKey: keys.formulas(subjectId),
    queryFn: () => api.get<{ formulas: FormulaRow[] }>(`/formulas${subjectId ? `?subject_id=${subjectId}` : ''}`),
  });

export const useFoundFormulas = (subjectId: string, offset: number, enabled: boolean) =>
  useQuery({
    queryKey: keys.found(subjectId, offset), enabled,
    queryFn: () => api.get<{ found: FoundFormula[]; pages_read: number; next_offset: number | null }>(
      `/formulas/found?offset=${offset}${subjectId ? `&subject_id=${subjectId}` : ''}`),
  });

export function useFormulaActions() {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ['formulas'] });
  return {
    save: useMutation({
      mutationFn: ({ id, ...body }: FormulaBody & { id?: string }) => (id
        ? api.patch<{ formula: FormulaRow }>(`/formulas/${id}`, body) : api.post<{ formula: FormulaRow }>('/formulas', body)),
      onSuccess: refresh,
    }),
    remove: useMutation({ mutationFn: (id: string) => api.del<void>(`/formulas/${id}`), onSuccess: refresh }),
  };
}

/** {code, detail} of "this cannot be checked as it is written". */
export function problemOf(error: unknown): { code: string; detail: string } | null {
  const details = error instanceof ApiException ? (error.details as { code?: string; detail?: string } | undefined) : undefined;
  return details?.code ? { code: details.code, detail: details.detail ?? '' } : null;
}
