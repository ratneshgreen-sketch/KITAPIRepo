-- =================================================================
-- KIT — Supabase schema for website backend
-- Run in: Supabase Dashboard → SQL Editor → New query → Run
-- Idempotent: safe to re-run.
-- =================================================================

create table if not exists public.inquiries (
  id          bigserial primary key,
  topic       text,
  name        text not null,
  email       text not null,
  company     text,
  phone       text,
  message     text not null,
  consent     boolean default false,
  source      text default 'contact',
  user_agent  text,
  ip_hash     text,
  created_at  timestamptz default now()
);

create table if not exists public.applications (
  id              bigserial primary key,
  role            text not null,
  name            text not null,
  email           text not null,
  phone           text,
  linkedin        text,
  experience_yrs  numeric,
  current_ctc     text,
  expected_ctc    text,
  notice_period   text,
  location        text,
  skills          text not null,
  cover_note      text,
  consent         boolean default false,
  user_agent      text,
  ip_hash         text,
  cv_filename     text,
  cv_mime         text,
  cv_size         integer,
  cv_base64       text,
  created_at      timestamptz default now()
);

-- Add CV columns to existing tables (safe to re-run)
alter table public.applications add column if not exists cv_filename text;
alter table public.applications add column if not exists cv_mime     text;
alter table public.applications add column if not exists cv_size     integer;
alter table public.applications add column if not exists cv_base64   text;

create index if not exists inquiries_created_at_idx    on public.inquiries (created_at desc);
create index if not exists inquiries_email_idx         on public.inquiries (email);
create index if not exists applications_created_at_idx on public.applications (created_at desc);
create index if not exists applications_role_idx       on public.applications (role);
create index if not exists applications_email_idx      on public.applications (email);

-- =================================================================
-- Row-Level Security
-- The Node API uses the service_role key which bypasses RLS.
-- We deny anon/authenticated direct access entirely so the data
-- stays protected even if the public anon key is leaked.
-- =================================================================
alter table public.inquiries     enable row level security;
alter table public.applications  enable row level security;
-- (no policies = no anon/authenticated reads or writes; service_role still works)
