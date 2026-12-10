/** The Files tab of the Subjects hub. */
export const FILES_PATH = '/subjects?tab=files';

/**
 * Where a file opens: the Files tab, at a page and in a view (U2; old `/materials?open=` links redirect here).
 * Without a file id it opens the Files tab itself.
 */
export function fileLink(materialId: string | null | undefined, page?: number | null, view?: 'read'): string {
  if (!materialId) return FILES_PATH;
  return `${FILES_PATH}&open=${materialId}${page ? `&page=${page}` : ''}${view ? `&view=${view}` : ''}`;
}
