-- Precise topic links: every link between a material and a syllabus topic says WHY (reason), WHERE exactly (evidence:
-- the pages/slides with their score and a short quote) and HOW MUCH (strength). Nexora's mapping scorer suggests links;
-- the student confirms them. Each material also records how the student wants it linked.
alter table public.material_topic_mappings
  add column reason   text check (char_length(reason) <= 600),
  add column evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence) = 'array' and jsonb_array_length(evidence) <= 40),
  add column strength text check (strength in ('teaches', 'covers_part', 'mentions'));

alter table public.materials
  add column link_mode text not null default 'suggest' check (link_mode in ('suggest', 'manual'));
