/** Small parts shared by the checker and the formula sheet (25R). */
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/primitives';
import { renderMath } from '../../components/ui/mathLite';
import type { UnitCheck, Words } from './hooks';

export function Formula({ latex, className }: { latex: string; className?: string }) {
  return <span className={`font-serif ${className ?? ''}`}>{renderMath(latex, 'f')}</span>;
}

/** Plain words for "this cannot be read" codes. The English detail (which sign, which bracket) is added in English only. */
export function useProblemText() {
  const { t, i18n } = useTranslation();
  return (code: string | null | undefined, detail?: string | null): string => {
    const text = t(`checker.p_${code}`, { x: detail ?? '', defaultValue: '' }) || t('checker.p_other');
    return code === 'syntax' && detail && i18n.language === 'en' ? `${text} (${detail})` : text;
  };
}

/** "Is ma one name, or m times a?" */
export function AskWord({ word, onChoose }: { word: string; onChoose: (words: Words) => void }) {
  const { t } = useTranslation();
  const product = /^[A-Za-z]+$/.test(word);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>{t('checker.ask_word', { word })}</span>
      {product && <Button size="sm" variant="secondary" onClick={() => onChoose({ [word]: 'split' })}>{[...word].join(' × ')}</Button>}
      <Button size="sm" variant="secondary" onClick={() => onChoose({ [word]: 'one' })}>{t('checker.one_name', { word })}</Button>
    </div>
  );
}

export function useUnitText() {
  const { t } = useTranslation();
  return (u: UnitCheck): string => {
    if (u.status === 'match') return t('formulas.u_match', { unit: u.left === '1' ? t('formulas.no_unit') : u.left });
    if (u.status === 'not_given') return t('formulas.u_not_given', { names: (u.missing ?? []).join(', ') });
    if (u.status === 'bad_unit') return t('formulas.u_bad_unit', { name: u.symbol });
    if (u.status === 'not_readable') return t('formulas.u_not_readable');
    const side = (v?: string) => (v === '1' || !v ? t('formulas.no_unit') : v);
    return u.code === 'sides' || !u.detail ? t('formulas.u_sides', { left: side(u.left), right: side(u.right) })
      : t('formulas.u_inside', { where: u.detail, left: side(u.left), right: side(u.right) });
  };
}

export const UNIT_TONE = { match: 'success', mismatch: 'danger', not_given: 'neutral', not_readable: 'neutral', bad_unit: 'warning' } as const;
