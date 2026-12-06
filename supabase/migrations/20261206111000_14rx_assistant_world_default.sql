-- 14R review (part B) — the Study Assistant answers any question (materials first, then Wikipedia, the web and the
-- tutor's own knowledge), so new students start in "Materials + world knowledge". Existing students keep the mode
-- they chose; "From my materials only" stays one click away in every chat.
alter table public.user_profiles alter column ai_mode set default 'learning';
comment on column public.user_profiles.ai_mode is
  'Default answer mode for new chats: learning = materials + world knowledge (default), grounded = materials only.';
