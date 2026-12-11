-- A new academic batch starts with every active branch already in the campus.
-- Branches created later still need an explicit session_branches link.
create or replace function public.link_active_branches_to_new_session()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not (public.is_platform_admin() or public.is_campus_admin_for(new.campus_id)) then
    raise exception 'Only an administrator for this campus can create an academic session';
  end if;

  insert into public.session_branches(campus_id, session_id, branch_id, created_by)
  select new.campus_id, new.id, b.id, auth.uid()
  from public.branches b
  where b.campus_id = new.campus_id and b.is_active
  on conflict (session_id, branch_id) do nothing;

  return new;
end;
$$;
revoke all on function public.link_active_branches_to_new_session() from public, anon, authenticated;
drop trigger if exists link_active_branches_to_new_session on public.academic_sessions;
create trigger link_active_branches_to_new_session
after insert on public.academic_sessions
for each row execute function public.link_active_branches_to_new_session();

-- Subjects are reusable within a branch, while this table records which ones
-- are actually part of a specific session + branch curriculum.
create table if not exists public.session_branch_subjects (
  campus_id uuid not null,
  session_id uuid not null,
  branch_id uuid not null,
  subject_id uuid not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (session_id, branch_id, subject_id),
  foreign key (campus_id, session_id) references public.academic_sessions(campus_id, id) on delete cascade,
  foreign key (campus_id, branch_id) references public.branches(campus_id, id) on delete cascade,
  foreign key (session_id, branch_id) references public.session_branches(session_id, branch_id) on delete cascade,
  foreign key (branch_id, subject_id) references public.subjects(branch_id, id) on delete cascade
);

alter table public.session_branch_subjects enable row level security;
drop policy if exists "Campus admins manage session branch subjects" on public.session_branch_subjects;
create policy "Campus admins manage session branch subjects"
  on public.session_branch_subjects for all to authenticated
  using (public.is_campus_admin_for(campus_id))
  with check (public.is_campus_admin_for(campus_id));
grant select, insert, update, delete on public.session_branch_subjects to authenticated;

-- Keep every existing class curriculum valid when the new session-specific
-- link becomes required for future classes.
insert into public.session_branch_subjects(campus_id, session_id, branch_id, subject_id, created_by)
select b.campus_id, c.academic_session_id, c.branch_id, cs.subject_id, c.created_by
from public.class_subjects cs
join public.classes c on c.id = cs.class_id
join public.branches b on b.id = c.branch_id
join public.session_branches sb on sb.session_id = c.academic_session_id and sb.branch_id = c.branch_id
where c.academic_session_id is not null
on conflict (session_id, branch_id, subject_id) do nothing;

alter table public.class_subjects
  add column if not exists academic_session_id uuid;
update public.class_subjects cs
set academic_session_id = c.academic_session_id
from public.classes c
where c.id = cs.class_id
  and cs.academic_session_id is distinct from c.academic_session_id;

-- Existing branch subjects remain selectable in each already-linked cohort;
-- admins can remove subjects from a cohort before creating its classes.
insert into public.session_branch_subjects(campus_id, session_id, branch_id, subject_id)
select sb.campus_id, sb.session_id, sb.branch_id, s.id
from public.session_branches sb
join public.subjects s on s.branch_id = sb.branch_id
on conflict (session_id, branch_id, subject_id) do nothing;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'class_subjects_session_branch_subject_fk') then
    alter table public.class_subjects
      add constraint class_subjects_session_branch_subject_fk
      foreign key (academic_session_id, branch_id, subject_id)
      references public.session_branch_subjects(session_id, branch_id, subject_id)
      on delete restrict;
  end if;
end $$;

create or replace function public.validate_class_subject_session()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  resolved_session uuid;
begin
  select c.academic_session_id into resolved_session
  from public.classes c
  where c.id = new.class_id and c.branch_id = new.branch_id;

  if not found then
    raise exception 'The subject must belong to the class branch';
  end if;

  new.academic_session_id := resolved_session;
  if resolved_session is not null and not exists (
    select 1 from public.session_branch_subjects sbs
    where sbs.session_id = resolved_session
      and sbs.branch_id = new.branch_id
      and sbs.subject_id = new.subject_id
  ) then
    raise exception 'Add this subject to the selected session and branch before assigning it to a class';
  end if;

  return new;
end;
$$;
drop trigger if exists validate_class_subject_session on public.class_subjects;
create trigger validate_class_subject_session
before insert or update of class_id, branch_id, subject_id
on public.class_subjects
for each row execute function public.validate_class_subject_session();
