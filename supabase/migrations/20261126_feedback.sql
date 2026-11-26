-- Feedback left through the tablet on the portfolio's Feedback section.
-- Visitors (the anon role) can add a row and nothing else: no reading, editing or deleting.
-- You read the messages in the Supabase dashboard (Table editor > feedback).

create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.feedback enable row level security;

drop policy if exists "visitors can leave feedback" on public.feedback;
create policy "visitors can leave feedback"
  on public.feedback
  for insert
  to anon
  with check (char_length(message) between 1 and 500);

revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon;
