alter table public.campus_enrollments
  add column if not exists college_roll_number text;

create unique index if not exists campus_enrollments_roll_number_key
  on public.campus_enrollments(campus_id, branch_id, session_id, upper(btrim(college_roll_number)))
  where college_roll_number is not null;

-- Teachers may see student enrollment identifiers only for a class they teach
-- and only when that student has requested or received that class membership.
drop policy if exists "Assigned teachers view enrollment details for class students" on public.campus_enrollments;
create policy "Assigned teachers view enrollment details for class students"
  on public.campus_enrollments for select to authenticated
  using (exists (
    select 1
    from public.class_memberships cm
    join public.classes c on c.id = cm.class_id
    where cm.student_id = campus_enrollments.user_id
      and cm.status in ('pending', 'active')
      and c.branch_id = campus_enrollments.branch_id
      and c.academic_session_id = campus_enrollments.session_id
      and public.teaches_class(c.id)
  ));

-- Class teachers need the requester's basic profile information to review a
-- pending class admission; other students' profiles remain private.
drop policy if exists "Profiles visible to self, campus admins, and shared class teachers" on public.profiles;
create policy "Profiles visible to self, campus admins, and shared class teachers"
  on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or public.is_platform_admin()
    or public.is_campus_admin_for_profile(id)
    or exists (
      select 1 from public.class_memberships cm
      where cm.student_id = profiles.id
        and cm.status in ('pending', 'active')
        and public.teaches_class(cm.class_id)
    )
    or exists (
      select 1 from public.class_teachers ct
      where ct.teacher_id = profiles.id and ct.teacher_id = auth.uid()
    )
    or (
      public.current_role() = 'student'
      and exists (
        select 1 from public.class_teachers ct
        where ct.teacher_id = profiles.id
          and public.is_active_student_in(ct.class_id)
      )
    )
  );

-- A student who already has an active campus enrollment may retry a rejected
-- class request. Keep the same class/campus/session checks used for first-time
-- requests; only allow the student's own rejected row to return to pending.
drop policy if exists "Students retry rejected class requests" on public.class_memberships;
create policy "Students retry rejected class requests"
  on public.class_memberships for update to authenticated
  using (
    student_id = auth.uid()
    and status = 'rejected'
    and public.current_role() = 'student'
    and public.account_is_active()
    and exists (
      select 1 from public.classes c
      join public.branches b on b.id = c.branch_id
      join public.campus_enrollments e
        on e.campus_id = b.campus_id
       and e.branch_id = c.branch_id
       and e.session_id = c.academic_session_id
      where c.id = class_memberships.class_id
        and e.user_id = auth.uid()
        and e.status = 'active'
    )
  )
  with check (
    student_id = auth.uid()
    and status = 'pending'
    and public.current_role() = 'student'
    and public.account_is_active()
    and exists (
      select 1 from public.classes c
      join public.branches b on b.id = c.branch_id
      join public.campus_enrollments e
        on e.campus_id = b.campus_id
       and e.branch_id = c.branch_id
       and e.session_id = c.academic_session_id
      where c.id = class_memberships.class_id
        and e.user_id = auth.uid()
        and e.status = 'active'
    )
  );
