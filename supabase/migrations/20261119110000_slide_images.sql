-- Exact view, part 2: each slide of a PowerPoint (made from the PowerPoint/LibreOffice PDF) is also stored as one
-- picture, so the viewer shows one clean slide at a time — no PDF-viewer toolbars, gutters or scrolling.
alter table public.material_versions
  add column rendition_images integer check (rendition_images between 0 and 2000);
