/** Which of the two set-up steps a student has finished, from queries the pages already use. */
import { useLibrary } from '../../features/materials/hooks';
import { useSubjects } from '../../features/subjects/hooks';

export interface SetupSteps {
  syllabus: boolean; // a subject of the active context has an active syllabus version
  files: boolean;    // at least one file is in the library
  loading: boolean;  // the library or the subjects are still loading: do not tell the student a step is missing yet
}

export function useSetupSteps(): SetupSteps {
  const subjects = useSubjects();
  const library = useLibrary('all');
  return {
    syllabus: (subjects.data?.subjects ?? []).some((s) => !!s.syllabus?.version_id),
    files: (library.data?.items?.length ?? 0) > 0,
    loading: subjects.isLoading || library.isLoading,
  };
}
