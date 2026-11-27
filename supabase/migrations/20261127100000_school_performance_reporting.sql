create table if not exists public.school_performance_consents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  consent_version text not null,
  consented_at timestamptz not null default now(),
  revoked_at timestamptz
);

create unique index if not exists idx_school_performance_consents_active
  on public.school_performance_consents(school_id, user_id)
  where revoked_at is null;

create index if not exists idx_school_performance_consents_school
  on public.school_performance_consents(school_id, user_id, consented_at desc);

alter table public.school_performance_consents enable row level security;
revoke all on public.school_performance_consents from anon, authenticated;
grant all on public.school_performance_consents to service_role;

create or replace function public.grant_school_performance_consent(
  p_school_id uuid,
  p_user_id uuid,
  p_consent_version text
)
returns public.school_performance_consents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_consent public.school_performance_consents%rowtype;
  v_membership_id uuid;
begin
  if p_consent_version <> 'school-performance-v1' then
    raise exception 'Unsupported school performance consent version';
  end if;

  select membership.id into v_membership_id
  from public.school_memberships membership
  join public.schools school on school.id = membership.school_id
  join public.profiles profile on profile.id = membership.user_id
  where membership.school_id = p_school_id
    and membership.user_id = p_user_id
    and membership.role = 'student'
    and membership.status = 'active'
    and school.status = 'active'
    and profile.role = 'student'
  for update of membership;

  if not found then
    raise exception 'An active student school membership is required to consent';
  end if;

  insert into public.school_performance_consents as active_consent (
    school_id, user_id, consent_version
  )
  values (p_school_id, p_user_id, p_consent_version)
  on conflict (school_id, user_id) where revoked_at is null
  do update set consent_version = active_consent.consent_version
  returning * into v_consent;

  return v_consent;
end;
$$;

create or replace function public.revoke_school_performance_consent_on_membership_end()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'active' and (
    new.status in ('left', 'removed')
    or (old.role = 'student' and new.role <> 'student')
  ) then
    update public.school_performance_consents
    set revoked_at = now()
    where school_id = new.school_id
      and user_id = new.user_id
      and revoked_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists school_membership_end_revokes_performance_consent
  on public.school_memberships;
create trigger school_membership_end_revokes_performance_consent
after update of status, role on public.school_memberships
for each row
execute function public.revoke_school_performance_consent_on_membership_end();

revoke all on function public.grant_school_performance_consent(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.grant_school_performance_consent(uuid, uuid, text)
  to service_role;
revoke all on function public.revoke_school_performance_consent_on_membership_end()
  from public, anon, authenticated;
