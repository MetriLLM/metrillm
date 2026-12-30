-- Optional for self-hosters using the original benchmark_leads schema.
-- Install when missing, or replace the reviewed June RPC after backing up its definition and grants.
-- Keep earlier clients in mind when retiring direct table writes.
begin;
create or replace function public.upsert_benchmark_lead(
  p_email text,
  p_email_hash text,
  p_nickname text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_email text := lower(trim(p_email));
  v_nickname text := nullif(trim(p_nickname), '');
  v_expected_hash text;
begin
  if v_email is null
    or char_length(v_email) < 3
    or char_length(v_email) > 320
    or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  then
    raise exception 'Invalid lead email';
  end if;

  if p_email_hash is null
    or char_length(p_email_hash) < 1
    or char_length(p_email_hash) > 128
  then
    raise exception 'Invalid lead email hash';
  end if;

  v_expected_hash := encode(sha256(convert_to(v_email, 'UTF8')), 'hex');
  if lower(p_email_hash) <> v_expected_hash then
    raise exception 'Lead email hash does not match email';
  end if;

  if v_nickname is not null
    and (char_length(v_nickname) < 2 or char_length(v_nickname) > 40)
  then
    raise exception 'Invalid lead nickname';
  end if;

  insert into public.benchmark_leads (
    email,
    email_hash,
    nickname,
    source,
    last_seen_at
  ) values (
    v_email,
    v_expected_hash,
    v_nickname,
    'cli',
    now()
  )
  -- Anonymous submissions cannot establish ownership of an existing address.
  on conflict (email_hash) do nothing;
end;
$$;

revoke all on function public.upsert_benchmark_lead(text, text, text) from public;
grant execute on function public.upsert_benchmark_lead(text, text, text) to anon;
commit;
