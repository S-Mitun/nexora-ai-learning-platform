-- Exact view of Office files: every PowerPoint / Word version (and legacy .ppt / .doc) is converted once to a PDF by
-- PowerPoint/Word or LibreOffice on the server ("rendition"), so the viewer shows the slides and pages exactly as the
-- author made them. Legacy .ppt/.doc files are then read from that PDF.
alter table public.material_versions
  add column rendition_path   text check (char_length(rendition_path) <= 500),
  add column rendition_status text check (rendition_status in ('pending', 'ready', 'failed', 'unavailable')),
  add column rendition_engine text check (char_length(rendition_engine) <= 40),
  add column rendition_error  text check (char_length(rendition_error) <= 500);

alter table public.processing_jobs drop constraint processing_jobs_kind_check;
alter table public.processing_jobs add constraint processing_jobs_kind_check
  check (kind in ('read_document', 'suggest_links', 'check_relevance', 'build_article', 'export_link_labels',
                  'render_original'));
