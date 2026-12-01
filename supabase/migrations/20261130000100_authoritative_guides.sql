begin;

-- Existing migrations stay unchanged. Accounts remain in the server's SQLite database.
alter table public.processed_guides
  add column title text,
  add column article text,
  add column updated_at timestamptz not null default now();

create or replace function public.touch_processed_guide()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

revoke all on function public.touch_processed_guide() from public, anon, authenticated;

create trigger processed_guides_touch_updated
before update on public.processed_guides
for each row execute function public.touch_processed_guide();

alter table public.processed_guides enable row level security;
revoke all on table public.processed_guides from public, anon, authenticated;
grant select, insert, update, delete on public.processed_guides to service_role;

commit;
