alter table public.school_private_courses
  add column if not exists archived_at timestamptz;

create or replace function public.delete_public_module_tree(
  p_course_id uuid,
  p_module_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted_count integer;
begin
  with recursive module_tree(id) as (
    select id
    from public.modules
    where id = p_module_id and course_id = p_course_id
    union
    select parent.id
    from public.modules child
    join public.modules parent
      on parent.id = child.parent_module_id
      and parent.course_id = child.course_id
    where child.id = p_module_id
      and child.course_id = p_course_id
      and not exists (
        select 1
        from public.modules sibling
        where sibling.parent_module_id = parent.id
          and sibling.course_id = p_course_id
          and sibling.id <> child.id
      )
    union
    select child.id
    from public.modules child
    join module_tree parent on child.parent_module_id = parent.id
    where child.course_id = p_course_id
  )
  delete from public.modules
  where course_id = p_course_id
    and id in (select id from module_tree);

  get diagnostics v_deleted_count = row_count;
  return v_deleted_count > 0;
end;
$$;

revoke all on function public.delete_public_module_tree(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_public_module_tree(uuid, uuid) to service_role;

create or replace function public.delete_school_private_course_module_tree(
  p_school_id uuid,
  p_course_id uuid,
  p_module_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted_count integer;
begin
  if not exists (
    select 1
    from public.school_private_courses
    where id = p_course_id and school_id = p_school_id
  ) then
    return false;
  end if;

  with recursive module_tree(id) as (
    select id
    from public.school_private_course_modules
    where id = p_module_id and course_id = p_course_id
    union
    select parent.id
    from public.school_private_course_modules child
    join public.school_private_course_modules parent
      on parent.id = child.parent_module_id
      and parent.course_id = child.course_id
    where child.id = p_module_id
      and child.course_id = p_course_id
      and not exists (
        select 1
        from public.school_private_course_modules sibling
        where sibling.parent_module_id = parent.id
          and sibling.course_id = p_course_id
          and sibling.id <> child.id
      )
    union
    select child.id
    from public.school_private_course_modules child
    join module_tree parent on child.parent_module_id = parent.id
    where child.course_id = p_course_id
  )
  delete from public.school_private_course_modules
  where course_id = p_course_id
    and id in (select id from module_tree);

  get diagnostics v_deleted_count = row_count;
  if v_deleted_count > 0 then
    update public.school_private_courses
    set updated_at = now()
    where id = p_course_id and school_id = p_school_id;
  end if;
  return v_deleted_count > 0;
end;
$$;

revoke all on function public.delete_school_private_course_module_tree(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_school_private_course_module_tree(uuid, uuid, uuid) to service_role;

create or replace function public.set_school_private_course_roster(
  p_school_id uuid,
  p_course_id uuid,
  p_actor_id uuid,
  p_student_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member public.school_memberships%rowtype;
begin
  if coalesce(cardinality(p_student_ids), 0) > 500
    or coalesce(cardinality(p_student_ids), 0) <>
      (select count(distinct id) from unnest(coalesce(p_student_ids, array[]::uuid[])) as selected(id)) then
    raise exception 'Choose no more than 500 unique students';
  end if;

  perform 1
  from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select *
  into v_member
  from public.school_memberships
  where school_id = p_school_id
    and user_id = p_actor_id
    and status = 'active'
    and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_member.role = 'teacher' and not exists (
    select 1
    from public.school_seat_assignments
    where school_id = p_school_id
      and user_id = p_actor_id
      and role = 'teacher'
      and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1
    from public.school_partnership_entitlements
    where school_id = p_school_id
      and plan = 'pro'
      and status = 'active'
      and starts_at <= now()
      and ends_at > now()
  ) then
    raise exception 'An active School Pro term is required';
  end if;
  if not exists (
    select 1
    from public.school_private_courses
    where id = p_course_id and school_id = p_school_id
    for update
  ) then
    raise exception 'School course not found';
  end if;

  if coalesce(cardinality(p_student_ids), 0) > 0 and (
    select count(*)
    from public.school_memberships membership
    join public.school_seat_assignments seat
      on seat.school_id = membership.school_id
      and seat.user_id = membership.user_id
      and seat.role = 'student'
      and seat.status = 'active'
    where membership.school_id = p_school_id
      and membership.status = 'active'
      and membership.role = 'student'
      and membership.user_id = any(p_student_ids)
  ) <> cardinality(p_student_ids) then
    raise exception 'Every assigned learner must have an active student membership and seat';
  end if;

  if coalesce(cardinality(p_student_ids), 0) > 0 then
    insert into public.school_private_course_rosters (
      course_id, student_id, granted_by, status, granted_at, revoked_at, grace_expires_at
    )
    select p_course_id, selected.id, p_actor_id, 'active', now(), null, null
    from unnest(p_student_ids) as selected(id)
    on conflict (course_id, student_id) do update
    set granted_by = excluded.granted_by,
        status = 'active',
        granted_at = now(),
        revoked_at = null,
        grace_expires_at = null;
  end if;

  update public.school_private_course_rosters
  set status = 'revoked',
      revoked_at = now(),
      grace_expires_at = coalesce(grace_expires_at, now() + interval '28 days')
  where course_id = p_course_id
    and status = 'active'
    and not (student_id = any(coalesce(p_student_ids, array[]::uuid[])));
end;
$$;

revoke all on function public.set_school_private_course_roster(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.set_school_private_course_roster(uuid, uuid, uuid, uuid[]) to service_role;
