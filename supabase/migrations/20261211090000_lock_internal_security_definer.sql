-- Trigger/event-trigger handlers and legacy campus creation are not RPC APIs.
do $$
declare fn record;
begin
  for fn in
    select p.oid::regprocedure as signature,
      exists (select 1 from pg_trigger t where t.tgfoid=p.oid and not t.tgisinternal) as is_trigger,
      exists (select 1 from pg_event_trigger et where et.evtfoid=p.oid) as is_event_trigger
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and (p.proname='create_campus'
        or exists (select 1 from pg_trigger t where t.tgfoid=p.oid and not t.tgisinternal)
        or exists (select 1 from pg_event_trigger et where et.evtfoid=p.oid))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', fn.signature);
  end loop;
end;
$$;
