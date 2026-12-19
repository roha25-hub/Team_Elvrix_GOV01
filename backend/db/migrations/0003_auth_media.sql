-- =====================================================================
-- CivicResolve · 0003_auth_media.sql
-- Phone-OTP accounts (our own, not Supabase Auth), sessions, photo storage.
--
-- Aadhaar: the full number is NEVER stored. Only an HMAC hash (to stop
-- duplicate accounts) and the last 4 digits (to show XXXX-XXXX-1234).
-- =====================================================================

-- profiles becomes our own user table
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles alter column id set default gen_random_uuid();
alter table public.profiles
  add column phone             text not null unique check (phone ~ '^\+91[6-9][0-9]{9}$'),
  add column phone_verified_at timestamptz,
  add column aadhaar_hash      text unique,
  add column aadhaar_last4     text check (aadhaar_last4 ~ '^[0-9]{4}$'),
  add column is_active         boolean not null default true;

-- One OTP attempt window. The code itself is stored only as an HMAC hash.
create table public.otp_challenges (
  id          uuid primary key default gen_random_uuid(),
  phone       text not null,
  purpose     text not null check (purpose in ('login', 'register')),
  code_hash   text not null,
  payload     jsonb,                        -- registration details until verified
  attempts    integer not null default 0,
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  client_ip   inet,
  created_at  timestamptz not null default now()
);
create index otp_challenges_phone_idx on public.otp_challenges (phone, created_at desc);

-- Server-side sessions so logout really ends a session.
create table public.sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  client_ip  inet,
  user_agent text check (char_length(user_agent) <= 300)
);
create index sessions_user_idx on public.sessions (user_id);

-- Photos: re-encoded JPEG (metadata stripped), with hashes to detect reuse.
create table public.media (
  id          uuid primary key default gen_random_uuid(),
  sha256      text not null,
  phash       text not null,                -- 64-bit difference hash (hex)
  mime        text not null check (mime = 'image/jpeg'),
  width       integer not null,
  height      integer not null,
  bytes       bytea not null check (octet_length(bytes) <= 3000000),
  uploaded_by uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index media_phash_idx on public.media (phash);

alter table public.reports   add column photo_id uuid references public.media(id);
alter table public.evidence  add column photo_id uuid references public.media(id);
alter table public.disputes  add column photo_id uuid references public.media(id);
alter table public.incidents add column reopening_requested boolean not null default false;

-- Text similarity for duplicate detection
create extension if not exists pg_trgm with schema extensions;

-- Security: RLS on, Data API closed, only civic_api may use the new tables.
do $$
declare t text;
begin
  foreach t in array array['otp_challenges', 'sessions', 'media'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to civic_api', t);
    execute format('create policy civic_api_access on public.%I for all to civic_api using (true) with check (true)', t);
  end loop;
end $$;
