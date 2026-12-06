create table if not exists public.school_private_course_access_requests (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  check (
    (status = 'pending' and reviewed_at is null and reviewed_by is null)
    or (status in ('approved', 'denied') and reviewed_at is not null and reviewed_by is not null)
  )
);

create unique index if not exists idx_school_private_course_access_requests_pending
  on public.school_private_course_access_requests(course_id, student_id)
  where status = 'pending';
create index if not exists idx_school_private_course_access_requests_course
  on public.school_private_course_access_requests(course_id, requested_at)
  where status = 'pending';
create index if not exists idx_school_private_course_access_requests_student
  on public.school_private_course_access_requests(student_id, requested_at desc);

alter table public.school_private_course_access_requests enable row level security;
revoke all on public.school_private_course_access_requests from anon, authenticated;
grant all on public.school_private_course_access_requests to service_role;

create index if not exists idx_profiles_lower_email
  on public.profiles(lower(email));

create or replace function public.search_school_course_eligible_students(
  p_school_id uuid,
  p_search text,
  p_offset integer,
  p_limit integer
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with eligible as (
    select
      membership.user_id,
      coalesce(nullif(trim(profile.full_name), ''), 'School learner') as full_name,
      profile.email
    from public.school_memberships membership
    join public.school_seat_assignments seat
      on seat.school_id = membership.school_id
      and seat.user_id = membership.user_id
      and seat.role = 'student'
      and seat.status = 'active'
    join public.profiles profile on profile.id = membership.user_id
    where membership.school_id = p_school_id
      and membership.role = 'student'
      and membership.status = 'active'
      and (
        nullif(trim(p_search), '') is null
        or strpos(lower(coalesce(profile.full_name, '')), lower(trim(p_search))) > 0
        or strpos(lower(profile.email), lower(trim(p_search))) > 0
      )
  ),
  totals as (
    select count(*) as total from eligible
  ),
  bounds as (
    select
      greatest(1, least(coalesce(p_limit, 25), 50)) as page_limit,
      total,
      case
        when total = 0 then 0
        else least(
          greatest(coalesce(p_offset, 0), 0),
          ((total - 1) / greatest(1, least(coalesce(p_limit, 25), 50)))
            * greatest(1, least(coalesce(p_limit, 25), 50))
        )
      end as page_offset
    from totals
  ),
  ranked as (
    select eligible.*,
      row_number() over (
        order by lower(eligible.full_name), lower(eligible.email), eligible.user_id
      ) as row_num
    from eligible
  ),
  page as (
    select ranked.*
    from ranked cross join bounds
    where ranked.row_num > bounds.page_offset
      and ranked.row_num <= bounds.page_offset + bounds.page_limit
  )
  select jsonb_build_object(
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', page.user_id,
        'fullName', page.full_name,
        'email', page.email
      ) order by page.row_num)
      from page
    ), '[]'::jsonb),
    'total', bounds.total,
    'offset', bounds.page_offset,
    'limit', bounds.page_limit
  )
  from bounds;
$$;

create or replace function public.lookup_school_course_eligible_students(
  p_school_id uuid,
  p_emails text[]
)
returns table(user_id uuid, full_name text, email text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select membership.user_id,
    coalesce(nullif(trim(profile.full_name), ''), 'School learner') as full_name,
    profile.email
  from public.school_memberships membership
  join public.school_seat_assignments seat
    on seat.school_id = membership.school_id
    and seat.user_id = membership.user_id
    and seat.role = 'student'
    and seat.status = 'active'
  join public.profiles profile on profile.id = membership.user_id
  where membership.school_id = p_school_id
    and membership.role = 'student'
    and membership.status = 'active'
    and lower(profile.email) = any(coalesce(p_emails, array[]::text[]))
  order by lower(coalesce(profile.full_name, '')), lower(profile.email), membership.user_id;
$$;

create or replace function public.request_school_private_course_access(
  p_school_id uuid,
  p_course_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course public.school_private_courses%rowtype;
  v_request public.school_private_course_access_requests%rowtype;
begin
  perform 1 from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and plan = 'pro' and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active School Pro term is required';
  end if;
  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id and user_id = p_student_id
      and status = 'active' and role = 'student'
  ) then
    raise exception 'An active student school membership is required';
  end if;
  if not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_student_id
      and role = 'student' and status = 'active'
  ) then
    raise exception 'An active student seat is required before requesting course access';
  end if;

  select * into v_course
  from public.school_private_courses
  where id = p_course_id and school_id = p_school_id and status = 'published'
  for update;
  if not found then
    raise exception 'Published school course not found';
  end if;

  if exists (
    select 1 from public.school_private_course_rosters roster
    where roster.course_id = p_course_id and roster.student_id = p_student_id
      and (
        roster.status = 'active'
        or (roster.status = 'revoked' and roster.grace_expires_at > now())
      )
  ) or exists (
    select 1 from public.school_private_course_class_rosters roster
    where roster.course_id = p_course_id and roster.student_id = p_student_id
      and (
        roster.status = 'active'
        or (roster.status = 'revoked' and roster.grace_expires_at > now())
      )
  ) then
    raise exception 'You already have access to this course';
  end if;

  if exists (
    select 1 from public.school_private_course_access_requests
    where course_id = p_course_id and student_id = p_student_id and status = 'pending'
  ) then
    raise exception 'Your request for this course is already pending';
  end if;

  insert into public.school_private_course_access_requests (course_id, student_id)
  values (p_course_id, p_student_id)
  returning * into v_request;

  return jsonb_build_object(
    'id', v_request.id,
    'courseId', v_course.id,
    'courseTitle', v_course.title,
    'status', v_request.status
  );
end;
$$;

create or replace function public.review_school_private_course_access_request(
  p_school_id uuid,
  p_course_id uuid,
  p_request_id uuid,
  p_actor_id uuid,
  p_decision text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.school_private_course_access_requests%rowtype;
  v_course public.school_private_courses%rowtype;
begin
  if p_decision is null or p_decision not in ('approve', 'deny') then
    raise exception 'Invalid course access request decision';
  end if;

  perform 1 from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;
  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id and user_id = p_actor_id
      and status = 'active' and role = 'school_admin'
  ) then
    raise exception 'School administrator access required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and plan = 'pro' and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active School Pro term is required';
  end if;

  select * into v_course
  from public.school_private_courses
  where id = p_course_id and school_id = p_school_id
  for update;
  if not found then
    raise exception 'School course not found';
  end if;

  select * into v_request
  from public.school_private_course_access_requests
  where id = p_request_id and course_id = p_course_id
  for update;
  if not found then
    raise exception 'Course access request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'This course access request has already been reviewed';
  end if;

  if p_decision = 'approve' then
    if v_course.status <> 'published' then
      raise exception 'Restore the course before approving access requests';
    end if;
    if not exists (
      select 1
      from public.school_memberships membership
      join public.school_seat_assignments seat
        on seat.school_id = membership.school_id
        and seat.user_id = membership.user_id
        and seat.role = 'student'
        and seat.status = 'active'
      where membership.school_id = p_school_id
        and membership.user_id = v_request.student_id
        and membership.status = 'active'
        and membership.role = 'student'
    ) then
      raise exception 'Student school membership and seat must remain active';
    end if;
    if not exists (
      select 1 from public.school_private_course_rosters
      where course_id = p_course_id and student_id = v_request.student_id and status = 'active'
    ) and (
      select count(*) from public.school_private_course_rosters
      where course_id = p_course_id and status = 'active'
    ) >= 500 then
      raise exception 'The individual student roster limit has been reached';
    end if;

    insert into public.school_private_course_rosters (course_id, student_id, granted_by)
    values (p_course_id, v_request.student_id, p_actor_id)
    on conflict (course_id, student_id) do update
    set granted_by = excluded.granted_by,
        status = 'active',
        granted_at = now(),
        revoked_at = null,
        grace_expires_at = null;
  end if;

  update public.school_private_course_access_requests
  set status = case when p_decision = 'approve' then 'approved' else 'denied' end,
      reviewed_at = now(),
      reviewed_by = p_actor_id
  where id = p_request_id;
end;
$$;

revoke all on function public.search_school_course_eligible_students(uuid, text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.lookup_school_course_eligible_students(uuid, text[])
  from public, anon, authenticated;
revoke all on function public.request_school_private_course_access(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.review_school_private_course_access_request(uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.search_school_course_eligible_students(uuid, text, integer, integer)
  to service_role;
grant execute on function public.lookup_school_course_eligible_students(uuid, text[])
  to service_role;
grant execute on function public.request_school_private_course_access(uuid, uuid, uuid)
  to service_role;
grant execute on function public.review_school_private_course_access_request(uuid, uuid, uuid, uuid, text)
  to service_role;
