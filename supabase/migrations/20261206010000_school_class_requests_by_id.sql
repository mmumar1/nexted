create or replace function public.request_school_class_join_by_id(
  p_school_id uuid,
  p_class_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_class public.school_classes%rowtype;
  v_request public.school_class_join_requests%rowtype;
begin
  perform 1
  from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select *
  into v_class
  from public.school_classes
  where id = p_class_id
    and school_id = p_school_id
    and status = 'active'
  for update;
  if not found then
    raise exception 'Active school class not found';
  end if;

  if not exists (
    select 1
    from public.school_partnership_entitlements
    where school_id = p_school_id
      and status = 'active'
      and starts_at <= now()
      and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;
  if not exists (
    select 1
    from public.school_memberships
    where school_id = p_school_id
      and user_id = p_student_id
      and status = 'active'
      and role = 'student'
  ) then
    raise exception 'Join the school as a student before requesting a class place';
  end if;
  if not exists (
    select 1
    from public.school_seat_assignments
    where school_id = p_school_id
      and user_id = p_student_id
      and role = 'student'
      and status = 'active'
  ) then
    raise exception 'An active student seat is required before requesting a class place';
  end if;
  if exists (
    select 1
    from public.school_class_memberships
    where class_id = p_class_id
      and student_id = p_student_id
      and status = 'active'
  ) then
    raise exception 'You are already in this class';
  end if;
  if exists (
    select 1
    from public.school_class_join_requests
    where class_id = p_class_id
      and student_id = p_student_id
      and status = 'pending'
  ) then
    raise exception 'Your request to join this class is already pending';
  end if;

  insert into public.school_class_join_requests (class_id, student_id)
  values (p_class_id, p_student_id)
  returning * into v_request;

  return jsonb_build_object(
    'id', v_request.id,
    'classId', v_class.id,
    'className', v_class.name,
    'academicYear', v_class.academic_year,
    'status', v_request.status
  );
end;
$$;

revoke all on function public.request_school_class_join_by_id(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.request_school_class_join_by_id(uuid, uuid, uuid)
  to service_role;
