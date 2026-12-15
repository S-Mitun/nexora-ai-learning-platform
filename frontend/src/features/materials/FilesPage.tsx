/** My notes (/files): the student's own files, the same library the Subjects hub shows in its Files tab. */
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../components/ui/primitives';
import { FilesLibrary } from './FilesLibrary';

export function FilesPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('nav.files')} />
      <FilesLibrary />
    </>
  );
}
