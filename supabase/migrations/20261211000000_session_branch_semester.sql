-- Track semester progression for each cohort (academic session + branch).
alter table public.session_branches
  add column if not exists current_semester smallint not null default 1
  check (current_semester between 1 and 12);

drop policy if exists "Campus admins update cohort semester" on public.session_branches;
create policy "Campus admins update cohort semester" on public.session_branches
  for update to authenticated
  using (public.is_campus_admin_for(campus_id))
  with check (public.is_campus_admin_for(campus_id));

grant update (current_semester) on public.session_branches to authenticated;
