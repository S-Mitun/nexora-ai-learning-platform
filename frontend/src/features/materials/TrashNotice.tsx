/** The warning above the Trash list (23R): files stay until the student deletes them, or switches the 30-day rule on. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button } from '../../components/ui/primitives';
import { Dialog } from '../../components/ui/overlays';
import { useToast } from '../../components/ui/toast';
import { useChangeDataSettings, useDataSettings, type DataSettingsChange } from '../settings/dataSettings';

/** The question itself, also used in Settings: nothing is switched on without having read it. */
export function TrashRuleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const change = useChangeDataSettings();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('trash.confirm_title')} description={t('trash.confirm_text')}
            footer={(
              <>
                <Button variant="secondary" onClick={() => onOpenChange(false)}>{t('trash.cancel')}</Button>
                <Button variant="danger" loading={change.isPending} onClick={() => change.mutate({ trash_purge: true, trash_notice_seen: true }, {
                  onSuccess: () => onOpenChange(false), onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
                })}>{t('trash.confirm')}</Button>
              </>
            )} />
  );
}

export function TrashNotice() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const rule = useDataSettings().data;
  const change = useChangeDataSettings();
  const [asking, setAsking] = useState(false);
  if (!rule || typeof rule.trash_purge !== 'boolean') return null;
  const set = (body: DataSettingsChange) => change.mutate(body, { onError: (e) => notify({ kind: 'error', title: (e as Error).message }) });
  if (rule.trash_purge) {
    return (
      <Alert tone="warning" className="mb-4">
        {t('trash.on')}{' '}
        <button type="button" className="font-medium underline" disabled={change.isPending} onClick={() => set({ trash_purge: false })}>{t('trash.turn_off')}</button>
      </Alert>
    );
  }
  if (rule.trash_notice_seen) return null; // asked once, kept: not asked again (Settings › Your data still has it)
  return (
    <Alert className="mb-4" title={t('trash.title')}>
      <p>{t('trash.text')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>{t('trash.turn_on')}</Button>
        <Button size="sm" variant="ghost" loading={change.isPending} onClick={() => set({ trash_notice_seen: true })}>{t('trash.keep')}</Button>
      </div>
      <TrashRuleDialog open={asking} onOpenChange={setAsking} />
    </Alert>
  );
}
