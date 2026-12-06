-- 15R review: a syllabus line "Case Study: IP address planning and subnetting for an organization" was saved as a
-- topic called only "Case Study" with the real title as its one subtopic. The parser now keeps the whole phrase as
-- the title (curriculum/parser.py GENERIC_LABEL_RE); this renames topics already saved the old way.
-- Only top-level topics with exactly one subtopic are renamed; nothing is deleted.
update public.syllabus_topics t
set title = left(t.title || ': ' || c.title, 400)
from public.syllabus_topics c
where c.parent_id = t.id
  and t.parent_id is null
  and t.title ~* '^(case\s+stud(y|ies)|mini[\s-]?projects?|projects?|examples?|illustrations?|activit(y|ies)|demonstrations?|demos?)$'
  and (select count(*) from public.syllabus_topics x where x.parent_id = t.id) = 1;
