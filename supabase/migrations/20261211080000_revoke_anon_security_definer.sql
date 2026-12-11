-- Prevent anonymous callers from invoking privileged public-schema functions.
-- Authenticated helper/RPC functions remain available to the signed-in app.
do $$
declare
  fn record;
begin
  for fn in
    select p.oid, p.oid::regprocedure as signature,
      exists (select 1 from pg_trigger t where t.tgfoid=p.oid and not t.tgisinternal) as is_trigger,
      exists (select 1 from pg_event_trigger et where et.evtfoid=p.oid) as is_event_trigger
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
  loop
    execute format('revoke execute on function %s from public, anon', fn.signature);
    if not fn.is_trigger and not fn.is_event_trigger then
      execute format('grant execute on function %s to authenticated, service_role', fn.signature);
    end if;
  end loop;
end;
$$;
