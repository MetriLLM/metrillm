-- March installations only. Keep historical scores intact but unranked.
begin;
alter table public.benchmarks add constraint unranked_llama_cpp
check (global_score is null or not (
  lower(trim(coalesce(runtime_backend,''))) in ('llama-cpp','llamacpp','llama.cpp')
  or lower(trim(coalesce(result #>> '{metadata,runtimeBackend}',''))) in ('llama-cpp','llamacpp','llama.cpp')
)) not valid;

create or replace function public.get_rank(p_global_score integer, p_cpu text)
returns json
language sql stable
as $$
  select json_build_object(
    'total_count', count(*),
    'better_count', count(*) filter (where global_score > p_global_score),
    'cpu_total', count(*) filter (where cpu = p_cpu),
    'cpu_better', count(*) filter (where cpu = p_cpu and global_score > p_global_score)
  )
  from public.benchmarks where global_score is not null and not (
  lower(trim(coalesce(runtime_backend,''))) in ('llama-cpp','llamacpp','llama.cpp')
  or lower(trim(coalesce(result #>> '{metadata,runtimeBackend}',''))) in ('llama-cpp','llamacpp','llama.cpp')
  );
$$;
commit;
