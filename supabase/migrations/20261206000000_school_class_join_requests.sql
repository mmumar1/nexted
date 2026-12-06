create table if not exists public.school_class_join_codes (
  class_id uuid primary key references public.school_classes(id) on delete cascade,
  code_hash text not null unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table if not exists public.school_class_join_requests (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.school_classes(id) on delete cascade,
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

create unique index if not exists idx_school_class_join_requests_pending
  on public.school_class_join_requests(class_id, student_id)
  where status = 'pending';
create index if not exists idx_school_class_join_requests_class
  on public.school_class_join_requests(class_id, requested_at desc)
  where status = 'pending';
create index if not exists idx_school_class_join_requests_student
  on public.school_class_join_requests(student_id, requested_at desc);

alter table public.school_class_join_codes enable row level security;
alter table public.school_class_join_requests enable row level security;
revoke all on public.school_class_join_codes, public.school_class_join_requests from anon, authenticated;
grant all on public.school_class_join_codes, public.school_class_join_requests to service_role;

create or replace function public.create_school_class_join_code(
  p_school_id uuid,
  p_class_id uuid,
  p_actor_id uuid,
  p_code_hash text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_code_hash is null or length(p_code_hash) <> 64 then
    raise exception 'Invalid class join code';
  end if;

  perform 1 from public.schools where id = p_school_id and status = 'active' for update;
  if not found then
    raise exception 'School not found or active';
  end if;
  perform 1 from public.school_classes
  where id = p_class_id and school_id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'Active school class not found';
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
    where school_id = p_school_id and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;

  insert into public.school_class_join_codes (class_id, code_hash, created_by, created_at, revoked_at)
  values (p_class_id, p_code_hash, p_actor_id, now(), null)
  on conflict (class_id) do update
  set code_hash = excluded.code_hash,
      created_by = excluded.created_by,
      created_at = excluded.created_at,
      revoked_at = null;
end;
$$;

create or replace function public.request_school_class_join(
  p_code_hash text,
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
  select school_class.* into v_class
  from public.school_class_join_codes join_code
  join public.school_classes school_class on school_class.id = join_code.class_id
  join public.schools school on school.id = school_class.school_id
  where join_code.code_hash = p_code_hash
    and join_code.revoked_at is null
    and school_class.status = 'active'
    and school.status = 'active'
  for update of school_class;
  if not found then
    raise exception 'This class code is invalid, revoked, or unavailable';
  end if;

  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = v_class.school_id and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;
  if not exists (
    select 1 from public.school_memberships
    where school_id = v_class.school_id and user_id = p_student_id
      and status = 'active' and role = 'student'
  ) then
    raise exception 'Join the school as a student before requesting a class place';
  end if;
  if not exists (
    select 1 from public.school_seat_assignments
    where school_id = v_class.school_id and user_id = p_student_id
      and role = 'student' and status = 'active'
  ) then
    raise exception 'An active student seat is required before requesting a class place';
  end if;
  if exists (
    select 1 from public.school_class_memberships
    where class_id = v_class.id and student_id = p_student_id and status = 'active'
  ) then
    raise exception 'You are already in this class';
  end if;
  if exists (
    select 1 from public.school_class_join_requests
    where class_id = v_class.id and student_id = p_student_id and status = 'pending'
  ) then
    raise exception 'Your request to join this class is already pending';
  end if;

  insert into public.school_class_join_requests (class_id, student_id)
  values (v_class.id, p_student_id)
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

create or replace function public.review_school_class_join_request(
  p_school_id uuid,
  p_class_id uuid,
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
  v_request public.school_class_join_requests%rowtype;
  v_class public.school_classes%rowtype;
begin
  if p_decision is null or p_decision not in ('approve', 'deny') then
    raise exception 'Invalid class join request decision';
  end if;

  perform 1 from public.schools where id = p_school_id and status = 'active' for update;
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
    where school_id = p_school_id and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;

  select school_class.* into v_class
  from public.school_class_join_requests request
  join public.school_classes school_class on school_class.id = request.class_id
  where request.id = p_request_id
    and request.class_id = p_class_id
    and school_class.school_id = p_school_id
  for update of request, school_class;
  if not found then
    raise exception 'Class join request not found';
  end if;

  select * into v_request
  from public.school_class_join_requests
  where id = p_request_id
  for update;
  if v_request.status <> 'pending' then
    raise exception 'This class join request has already been reviewed';
  end if;

  if p_decision = 'approve' then
    if v_class.status <> 'active' then
      raise exception 'Restore the class before approving join requests';
    end if;
    perform 1 from public.school_memberships
    where school_id = p_school_id and user_id = v_request.student_id
      and status = 'active' and role = 'student'
    for update;
    if not found then
      raise exception 'Student school membership and seat must remain active';
    end if;
    perform 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = v_request.student_id
      and role = 'student' and status = 'active'
    for update;
    if not found then
      raise exception 'Student school membership and seat must remain active';
    end if;

    insert into public.school_class_memberships (class_id, student_id, status, joined_at, removed_at)
    values (v_class.id, v_request.student_id, 'active', now(), null)
    on conflict (class_id, student_id) do update
    set status = 'active', joined_at = now(), removed_at = null;
  end if;

  update public.school_class_join_requests
  set status = case when p_decision = 'approve' then 'approved' else 'denied' end,
      reviewed_at = now(),
      reviewed_by = p_actor_id
  where id = p_request_id;
end;
$$;

revoke all on function public.create_school_class_join_code(uuid, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.request_school_class_join(text, uuid)
  from public, anon, authenticated;
revoke all on function public.review_school_class_join_request(uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_school_class_join_code(uuid, uuid, uuid, text)
  to service_role;
grant execute on function public.request_school_class_join(text, uuid)
  to service_role;
grant execute on function public.review_school_class_join_request(uuid, uuid, uuid, uuid, text)
  to service_role;
