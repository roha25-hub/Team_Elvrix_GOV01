-- New complaint types the agent can recognise and route.
alter type public.issue_category add value if not exists 'highway';
alter type public.issue_category add value if not exists 'health';
alter type public.issue_category add value if not exists 'electricity';
alter type public.issue_category add value if not exists 'traffic';

-- Email OTP: sign-in codes are emailed (free, via Gmail SMTP). The phone stays the account ID.
alter table public.profiles add column if not exists email text,
                            add column if not exists email_verified_at timestamptz;
alter table public.profiles add constraint profiles_email_format
  check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
create unique index if not exists profiles_email_idx on public.profiles (lower(email)) where email is not null;
alter table public.otp_challenges add column if not exists channel text check (channel in ('email', 'sms', 'screen'));
