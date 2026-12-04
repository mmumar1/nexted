create table if not exists public.school_partnership_entitlements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  plan text not null check (plan in ('basic', 'pro')),
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  student_addon_blocks integer not null default 0
    check (student_addon_blocks between 0 and 1000),
  granted_by uuid not null references public.profiles(id),
  grant_reason text not null check (length(btrim(grant_reason)) between 5 and 500),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id),
  revocation_reason text,
  check (ends_at > starts_at),
  check (
    (status = 'active' and revoked_at is null and revoked_by is null and revocation_reason is null)
    or (status = 'revoked' and revoked_at is not null and revoked_by is not null and revocation_reason is not null)
  )
);

create table if not exists public.school_seat_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('student', 'teacher')),
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  granted_by uuid not null references public.profiles(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id),
  revocation_reason text,
  check (
    (status = 'active' and revoked_at is null and revoked_by is null and revocation_reason is null)
    or (status = 'revoked' and revoked_at is not null and revocation_reason is not null)
  )
);

create index if not exists idx_school_entitlements_current
  on public.school_partnership_entitlements(school_id, starts_at desc, ends_at)
  where status = 'active';

create unique index if not exists idx_school_seat_assignments_active
  on public.school_seat_assignments(school_id, user_id, role)
  where status = 'active';
create index if not exists idx_school_seat_assignments_capacity
  on public.school_seat_assignments(school_id, role)
  where status = 'active';

alter table public.school_partnership_entitlements enable row level security;
alter table public.school_seat_assignments enable row level security;
revoke all on public.school_partnership_entitlements, public.school_seat_assignments from anon, authenticated;
grant all on public.school_partnership_entitlements, public.school_seat_assignments to service_role;

create or replace function public.revoke_school_seats_on_membership_end()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'active' and (
    new.status in ('left', 'removed')
    or old.role is distinct from new.role
  ) then
    update public.school_seat_assignments
    set status = 'revoked',
        revoked_at = now(),
        revocation_reason = 'School membership ended or role changed'
    where school_id = new.school_id
      and user_id = new.user_id
      and status = 'active';
  end if;
  return new;
end;
$$;

drop trigger if exists school_membership_end_revokes_seats on public.school_memberships;
create trigger school_membership_end_revokes_seats
after update of status, role on public.school_memberships
for each row
execute function public.revoke_school_seats_on_membership_end();

create or replace function public.create_school_partnership_entitlement(
  p_school_id uuid,
  p_actor_id uuid,
  p_plan text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_student_addon_blocks integer,
  p_reason text
)
returns public.school_partnership_entitlements
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_school public.schools%rowtype;
  v_entitlement public.school_partnership_entitlements%rowtype;
  v_student_limit integer;
  v_teacher_limit integer;
  v_student_count bigint;
  v_teacher_count bigint;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_actor_id and role = 'super_admin'
  ) then
    raise exception 'Super administrator access required';
  end if;

  if p_plan is null or p_plan not in ('basic', 'pro') then
    raise exception 'Unsupported school plan';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'School term end must be after term start';
  end if;
  if p_student_addon_blocks is null or p_student_addon_blocks < 0 or p_student_addon_blocks > 1000 then
    raise exception 'Student add-on blocks must be between 0 and 1000';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 5 or length(btrim(p_reason)) > 500 then
    raise exception 'A grant reason between 5 and 500 characters is required';
  end if;

  select * into v_school
  from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or not active';
  end if;

  if exists (
    select 1
    from public.school_partnership_entitlements
    where school_id = p_school_id
      and status = 'active'
      and starts_at < p_ends_at
      and ends_at > p_starts_at
  ) then
    raise exception 'School entitlement dates overlap an existing term';
  end if;

  if p_plan = 'basic' then
    v_student_limit := 200 + (p_student_addon_blocks * 50);
    v_teacher_limit := 2;
  else
    v_student_limit := 500 + (p_student_addon_blocks * 50);
    v_teacher_limit := 10;
  end if;

  select
    count(*) filter (where role = 'student'),
    count(*) filter (where role = 'teacher')
  into v_student_count, v_teacher_count
  from public.school_seat_assignments
  where school_id = p_school_id and status = 'active';

  if v_student_count > v_student_limit then
    raise exception 'Current student seats exceed the requested plan capacity';
  end if;
  if v_teacher_count > v_teacher_limit then
    raise exception 'Current teacher seats exceed the requested plan limit';
  end if;

  insert into public.school_partnership_entitlements (
    school_id, plan, starts_at, ends_at, student_addon_blocks, granted_by, grant_reason
  )
  values (
    p_school_id, p_plan, p_starts_at, p_ends_at, p_student_addon_blocks, p_actor_id, btrim(p_reason)
  )
  returning * into v_entitlement;

  return v_entitlement;
end;
$$;

create or replace function public.grant_school_seat(
  p_school_id uuid,
  p_actor_id uuid,
  p_user_id uuid,
  p_role text
)
returns public.school_seat_assignments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_school public.schools%rowtype;
  v_entitlement public.school_partnership_entitlements%rowtype;
  v_assignment public.school_seat_assignments%rowtype;
  v_student_limit integer;
  v_teacher_limit integer;
  v_seat_count bigint;
begin
  if p_role not in ('student', 'teacher') then
    raise exception 'Only student and teacher seats can be assigned';
  end if;

  select * into v_school
  from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or not active';
  end if;

  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id
      and user_id = p_actor_id
      and role = 'school_admin'
      and status = 'active'
  ) then
    raise exception 'School administrator access required';
  end if;

  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id
      and user_id = p_user_id
      and role = p_role
      and status = 'active'
  ) then
    raise exception 'An active school membership with the requested role is required';
  end if;

  select * into v_entitlement
  from public.school_partnership_entitlements
  where school_id = p_school_id
    and status = 'active'
    and starts_at <= now()
    and ends_at > now()
  order by starts_at desc
  limit 1;
  if not found then
    raise exception 'An active school subscription is required to assign seats';
  end if;

  select * into v_assignment
  from public.school_seat_assignments
  where school_id = p_school_id
    and user_id = p_user_id
    and role = p_role
    and status = 'active';
  if found then
    return v_assignment;
  end if;

  if v_entitlement.plan = 'basic' then
    v_student_limit := 200 + (v_entitlement.student_addon_blocks * 50);
    v_teacher_limit := 2;
  else
    v_student_limit := 500 + (v_entitlement.student_addon_blocks * 50);
    v_teacher_limit := 10;
  end if;

  if p_role = 'student' then
    select count(*) into v_seat_count
    from public.school_seat_assignments
    where school_id = p_school_id and role = 'student' and status = 'active';
    if v_seat_count >= v_student_limit then
      raise exception 'School student capacity reached; purchase an additional 50-student block';
    end if;
  else
    select count(*) into v_seat_count
    from public.school_seat_assignments
    where school_id = p_school_id and role = 'teacher' and status = 'active';
    if v_seat_count >= v_teacher_limit then
      raise exception 'School teacher limit reached';
    end if;
  end if;

  insert into public.school_seat_assignments (school_id, user_id, role, granted_by)
  values (p_school_id, p_user_id, p_role, p_actor_id)
  returning * into v_assignment;
  return v_assignment;
end;
$$;

create or replace function public.revoke_school_seat(
  p_school_id uuid,
  p_actor_id uuid,
  p_user_id uuid,
  p_role text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_school public.schools%rowtype;
begin
  select * into v_school
  from public.schools
  where id = p_school_id
  for update;
  if not found then
    raise exception 'School not found';
  end if;
  if p_role not in ('student', 'teacher') then
    raise exception 'Only student and teacher seats can be revoked';
  end if;
  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id
      and user_id = p_actor_id
      and role = 'school_admin'
      and status = 'active'
  ) then
    raise exception 'School administrator access required';
  end if;

  update public.school_seat_assignments
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = p_actor_id,
      revocation_reason = 'Revoked by school administrator'
  where school_id = p_school_id
    and user_id = p_user_id
    and role = p_role
    and status = 'active';
  return found;
end;
$$;

revoke all on function public.create_school_partnership_entitlement(uuid, uuid, text, timestamptz, timestamptz, integer, text)
  from public, anon, authenticated;
revoke all on function public.grant_school_seat(uuid, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.revoke_school_seat(uuid, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.revoke_school_seats_on_membership_end()
  from public, anon, authenticated;
grant execute on function public.create_school_partnership_entitlement(uuid, uuid, text, timestamptz, timestamptz, integer, text)
  to service_role;
grant execute on function public.grant_school_seat(uuid, uuid, uuid, text)
  to service_role;
grant execute on function public.revoke_school_seat(uuid, uuid, uuid, text)
  to service_role;
