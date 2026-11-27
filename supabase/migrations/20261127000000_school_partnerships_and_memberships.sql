create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null,
  city_or_lga text not null,
  state text not null,
  school_type text not null,
  website_or_social_page text,
  partnership_tier text not null default 'tier2'
    check (partnership_tier in ('tier2', 'tier3')),
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create index if not exists idx_schools_name on public.schools(lower(name));

create table if not exists public.school_memberships (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('school_admin', 'teacher', 'student')),
  status text not null default 'active'
    check (status in ('active', 'left', 'removed')),
  invited_by uuid references public.profiles(id) on delete set null,
  joined_at timestamptz not null default now(),
  unique (school_id, user_id)
);

create index if not exists idx_school_memberships_user_active
  on public.school_memberships(user_id, school_id)
  where status = 'active';
create index if not exists idx_school_memberships_school_active
  on public.school_memberships(school_id, role, user_id)
  where status = 'active';

create table if not exists public.school_join_codes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  code_hash text not null unique,
  created_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_school_join_codes_active
  on public.school_join_codes(school_id, expires_at)
  where revoked_at is null;

create table if not exists public.school_invitations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  email text not null,
  role text not null check (role in ('school_admin', 'teacher', 'student')),
  token_hash text not null unique,
  invited_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_school_invitations_pending
  on public.school_invitations(school_id, lower(email), expires_at)
  where accepted_at is null;

alter table public.partnership_interests
  add column if not exists review_status text not null default 'pending'
    check (review_status in ('pending', 'approved')),
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles(id),
  add column if not exists school_id uuid references public.schools(id);

create index if not exists idx_partnership_interests_review_status
  on public.partnership_interests(review_status, submitted_at desc);

alter table public.schools enable row level security;
alter table public.school_memberships enable row level security;
alter table public.school_join_codes enable row level security;
alter table public.school_invitations enable row level security;

revoke all on public.schools, public.school_memberships, public.school_join_codes, public.school_invitations
  from anon, authenticated;
grant all on public.schools, public.school_memberships, public.school_join_codes, public.school_invitations
  to service_role;

create or replace function public.approve_school_partnership(
  p_interest_id uuid,
  p_reviewer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_application public.partnership_interests%rowtype;
  v_school public.schools%rowtype;
  v_owner_id uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_reviewer_id and role in ('admin', 'super_admin', 'superadmin')
  ) then
    raise exception 'Administrator access required';
  end if;

  select * into v_application
  from public.partnership_interests
  where id = p_interest_id
  for update;
  if not found then
    raise exception 'School application not found';
  end if;

  if v_application.school_id is not null then
    select * into v_school from public.schools where id = v_application.school_id;
    if found then
      return to_jsonb(v_school);
    end if;
  end if;

  select id into v_owner_id
  from public.profiles
  where lower(email) = lower(v_application.email_address)
  limit 1;
  if v_owner_id is null then
    raise exception 'The school contact must create a Learnpedia account before the application can be approved';
  end if;

  insert into public.schools (
    name, address, city_or_lga, state, school_type, website_or_social_page
  )
  values (
    v_application.school_name,
    v_application.school_address,
    v_application.city_or_lga,
    v_application.state,
    v_application.school_type,
    v_application.website_or_social_page
  )
  returning * into v_school;

  insert into public.school_memberships (school_id, user_id, role, status, invited_by)
  values (v_school.id, v_owner_id, 'school_admin', 'active', p_reviewer_id)
  on conflict (school_id, user_id)
  do update set role = 'school_admin', status = 'active';

  update public.partnership_interests
  set review_status = 'approved',
      reviewed_at = now(),
      reviewed_by = p_reviewer_id,
      school_id = v_school.id
  where id = p_interest_id;

  return to_jsonb(v_school);
end;
$$;

create or replace function public.join_school_with_code(
  p_code_hash text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code public.school_join_codes%rowtype;
  v_school public.schools%rowtype;
  v_membership public.school_memberships%rowtype;
begin
  select * into v_code
  from public.school_join_codes
  where code_hash = p_code_hash
    and revoked_at is null
    and expires_at > now();
  if not found then
    raise exception 'This school code is invalid, expired, or revoked';
  end if;

  select * into v_school from public.schools where id = v_code.school_id and status = 'active';
  if not found then
    raise exception 'This school is not currently accepting members';
  end if;

  insert into public.school_memberships as existing_membership (school_id, user_id, role, status)
  values (v_school.id, p_user_id, 'student', 'active')
  on conflict (school_id, user_id)
  do update set
    role = case
      when existing_membership.status = 'active' then existing_membership.role
      else 'student'
    end,
    status = 'active',
    joined_at = now()
  returning * into v_membership;

  return jsonb_build_object('school', to_jsonb(v_school), 'membership', to_jsonb(v_membership));
end;
$$;

create or replace function public.accept_school_invitation(
  p_token_hash text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invitation public.school_invitations%rowtype;
  v_profile public.profiles%rowtype;
  v_school public.schools%rowtype;
  v_membership public.school_memberships%rowtype;
begin
  select * into v_invitation
  from public.school_invitations
  where token_hash = p_token_hash
    and accepted_at is null
    and expires_at > now()
  for update;
  if not found then
    raise exception 'This school invitation is invalid, expired, or already used';
  end if;

  select * into v_profile from public.profiles where id = p_user_id;
  if not found or lower(v_profile.email) <> lower(v_invitation.email) then
    raise exception 'Sign in with the email address that received this invitation';
  end if;

  if exists (
    select 1 from public.school_memberships
    where school_id = v_invitation.school_id
      and user_id = p_user_id
      and status = 'active'
  ) then
    raise exception 'You are already an active member of this school';
  end if;

  select * into v_school from public.schools where id = v_invitation.school_id and status = 'active';
  if not found then
    raise exception 'This school is not currently accepting members';
  end if;

  insert into public.school_memberships (school_id, user_id, role, status, invited_by)
  values (v_school.id, p_user_id, v_invitation.role, 'active', v_invitation.invited_by)
  on conflict (school_id, user_id)
  do update set
    role = excluded.role,
    status = 'active',
    invited_by = excluded.invited_by,
    joined_at = now()
  returning * into v_membership;

  update public.school_invitations set accepted_at = now() where id = v_invitation.id;
  return jsonb_build_object('school', to_jsonb(v_school), 'membership', to_jsonb(v_membership));
end;
$$;

revoke all on function public.approve_school_partnership(uuid, uuid) from public, anon, authenticated;
revoke all on function public.join_school_with_code(text, uuid) from public, anon, authenticated;
revoke all on function public.accept_school_invitation(text, uuid) from public, anon, authenticated;
grant execute on function public.approve_school_partnership(uuid, uuid) to service_role;
grant execute on function public.join_school_with_code(text, uuid) to service_role;
grant execute on function public.accept_school_invitation(text, uuid) to service_role;
