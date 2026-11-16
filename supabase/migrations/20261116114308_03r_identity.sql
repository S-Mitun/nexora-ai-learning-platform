-- 03R — Unified identity: user profiles, shared triggers, RLS.
-- Internal helper functions live in the non-exposed `private` schema so PostgREST cannot call them.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Shared updated_at trigger function -----------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Profiles ---------------------------------------------------------------------------------------
create table public.user_profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  email                text,
  full_name            text check (char_length(full_name) <= 120),
  avatar_url           text check (char_length(avatar_url) <= 1024),
  ui_language          text not null default 'en' check (ui_language in ('en', 'ta', 'te')),
  ai_language          text not null default 'en' check (ai_language in ('en', 'ta', 'te')),
  onboarding_completed boolean not null default false,
  active_context_id    uuid,              -- FK added in 04R (academic_contexts)
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

comment on table public.user_profiles is 'One row per auth user; created by private.handle_new_user().';

create trigger user_profiles_set_updated_at
  before update on public.user_profiles
  for each row execute function private.set_updated_at();

alter table public.user_profiles enable row level security;

create policy "profiles: read own" on public.user_profiles
  for select to authenticated using ((select auth.uid()) = id);

create policy "profiles: update own" on public.user_profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Users may only change presentation fields; identity columns are protected by column grants.
revoke all on public.user_profiles from anon, authenticated;
grant select on public.user_profiles to authenticated;
grant update (full_name, avatar_url, ui_language, ai_language, onboarding_completed, active_context_id)
  on public.user_profiles to authenticated;

-- Create a profile for every new auth user (Google or email) ------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 120),
    left(coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'), 1024)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keep the profile e-mail in sync when the auth e-mail changes ----------------------------------
create or replace function private.sync_user_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.user_profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.sync_user_email();

revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke all on function private.sync_user_email() from public, anon, authenticated;
revoke all on function private.set_updated_at() from public, anon, authenticated;
