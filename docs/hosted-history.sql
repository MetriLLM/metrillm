-- Apply only to the reconciled June schema, after updating the web readers.
-- Take a private backup first. Never restore email hashes to the public API.
begin;
set local lock_timeout = '4s';
set local statement_timeout = '60s';
lock table public.benchmarks in share row exclusive mode;

create schema if not exists metrillm_private;
revoke all on schema metrillm_private from public, anon, authenticated;
create table metrillm_private.run_contacts (
  run_id uuid primary key references public.benchmarks(id) on delete cascade
    deferrable initially deferred,
  email_hash text not null check (email_hash ~ '^[0-9a-f]{64}$')
);
alter table metrillm_private.run_contacts enable row level security;
revoke all on metrillm_private.run_contacts from public, anon, authenticated;
create index run_contacts_email_idx on metrillm_private.run_contacts(email_hash, run_id);

-- Archive associations atomically. Invalid legacy hashes abort the migration.
insert into metrillm_private.run_contacts (run_id, email_hash)
select id, lower(result #>> '{submitter,emailHash}') from public.benchmarks
where result #> '{submitter,emailHash}' is not null;

update public.benchmarks set result = result #- '{submitter,emailHash}'
where result #> '{submitter,emailHash}' is not null;

create function metrillm_private.detach_contact() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if new.result #> '{submitter,emailHash}' is not null then
    insert into metrillm_private.run_contacts(run_id, email_hash)
    values (new.id, lower(new.result #>> '{submitter,emailHash}'));
    new.result := new.result #- '{submitter,emailHash}';
  end if;
  return new;
end;
$$;
revoke all on function metrillm_private.detach_contact() from public, anon, authenticated;
create trigger detach_contact before insert on public.benchmarks
for each row execute function metrillm_private.detach_contact();

-- The caller cannot supply a lookup address. It comes from the authenticated account.
create function public.my_benchmarks() returns setof public.benchmarks
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select b.*
  from auth.users u
  join metrillm_private.run_contacts c
    on c.email_hash = encode(sha256(convert_to(lower(trim(u.email)), 'UTF8')), 'hex')
  join public.benchmarks b on b.id = c.run_id
  where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;
revoke all on function public.my_benchmarks() from public, anon;
grant execute on function public.my_benchmarks() to authenticated;

-- Preserve the existing upload checks. Only an explicit false flag paired
-- with a missing measurement permits SQL NULL. New llama.cpp uploads have no rank.
alter policy "Anon can insert benchmark uploads" on public.benchmarks
with check (
  model is not null
  and tokens_per_second >= 0
  and ttft_ms >= 0
  and (
    (memory_percent between 0 and 10000 and
      (result #> '{performance,memoryFootprintAvailable}') is distinct from 'false'::jsonb)
    or (memory_percent is null and result #> '{performance,memoryFootprintAvailable}' = 'false'::jsonb
      and coalesce(result #> '{performance,memoryPercent}', 'null'::jsonb) in ('null'::jsonb, '0'::jsonb))
  )
  and (
    (runtime_backend = 'llama-cpp' and global_score is null
      and result #>> '{metadata,runtimeBackend}' = 'llama-cpp'
      and jsonb_typeof(result->'quality') = 'object'
      and model = result->>'model' and model !~ '[/\\]')
    or (lower(trim(coalesce(runtime_backend,''))) not in ('llama-cpp','llamacpp','llama.cpp')
      and lower(trim(coalesce(result #>> '{metadata,runtimeBackend}', ''))) not in ('llama-cpp','llamacpp','llama.cpp'))
  )
  and verdict in ('EXCELLENT', 'GOOD', 'MARGINAL', 'NOT RECOMMENDED')
  and raw_log_hash ~* '^[a-f0-9]{6,128}$'
  and jsonb_typeof(result) = 'object'
  and octet_length(result::text) <= 5242880
  and result ?& array['model','hardware','performance','fitness','timestamp','metadata']
  and not public.jsonb_has_disallowed_public_key(result)
);
notify pgrst, 'reload schema';
commit;
