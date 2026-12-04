create table if not exists public.school_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(btrim(code))),
  discount_percent integer not null check (discount_percent in (60, 100)),
  max_uses integer check (max_uses is null or max_uses > 0),
  expires_at timestamptz,
  is_active boolean not null default true,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.school_billing_invoices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  payer_id uuid not null references public.profiles(id),
  plan text not null check (plan in ('basic', 'pro')),
  student_addon_blocks integer not null default 0
    check (student_addon_blocks between 0 and 1000),
  base_amount integer not null check (base_amount >= 0),
  addon_amount integer not null check (addon_amount >= 0),
  discount_percent integer not null default 0
    check (discount_percent between 0 and 100),
  discount_amount integer not null default 0 check (discount_amount >= 0),
  total_amount integer not null check (total_amount >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  coupon_id uuid references public.school_coupons(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refunded')),
  provider_ref text unique,
  authorization_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 hour'),
  paid_at timestamptz,
  term_starts_at timestamptz,
  term_ends_at timestamptz,
  refunded_at timestamptz,
  check (discount_amount <= base_amount),
  check (total_amount = base_amount - discount_amount + addon_amount),
  check (
    (status in ('paid', 'refunded') and paid_at is not null and term_starts_at is not null and term_ends_at > term_starts_at)
    or (status in ('pending', 'failed') and paid_at is null and term_starts_at is null and term_ends_at is null)
  )
);

create table if not exists public.school_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.school_coupons(id) on delete restrict,
  invoice_id uuid not null unique references public.school_billing_invoices(id) on delete restrict,
  school_id uuid not null references public.schools(id) on delete cascade,
  status text not null default 'reserved'
    check (status in ('reserved', 'redeemed', 'released')),
  reserved_at timestamptz not null default now(),
  redeemed_at timestamptz,
  released_at timestamptz,
  check (
    (status = 'reserved' and redeemed_at is null and released_at is null)
    or (status = 'redeemed' and redeemed_at is not null and released_at is null)
    or (status = 'released' and released_at is not null and redeemed_at is null)
  )
);

alter table public.school_partnership_entitlements
  add column if not exists invoice_id uuid
  references public.school_billing_invoices(id) on delete set null;

create unique index if not exists idx_school_entitlements_invoice
  on public.school_partnership_entitlements(invoice_id)
  where invoice_id is not null;

create index if not exists idx_school_billing_invoices_school
  on public.school_billing_invoices(school_id, created_at desc);
create index if not exists idx_school_billing_invoices_pending
  on public.school_billing_invoices(school_id, created_at)
  where status = 'pending';
create index if not exists idx_school_coupon_redemptions_usage
  on public.school_coupon_redemptions(coupon_id, status);

create unique index if not exists idx_school_one_pending_invoice
  on public.school_billing_invoices(school_id)
  where status = 'pending';

alter table public.school_coupons enable row level security;
alter table public.school_billing_invoices enable row level security;
alter table public.school_coupon_redemptions enable row level security;
revoke all on public.school_coupons, public.school_billing_invoices, public.school_coupon_redemptions
  from anon, authenticated;
grant all on public.school_coupons, public.school_billing_invoices, public.school_coupon_redemptions
  to service_role;

create or replace function public.quote_school_billing(
  p_school_id uuid,
  p_actor_id uuid,
  p_plan text,
  p_student_addon_blocks integer,
  p_coupon_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_coupon public.school_coupons%rowtype;
  v_coupon_code text;
  v_used_count bigint;
  v_base_amount integer;
  v_addon_amount integer;
  v_discount_percent integer := 0;
  v_discount_amount integer := 0;
  v_student_limit integer;
  v_teacher_limit integer;
  v_student_count bigint;
  v_teacher_count bigint;
begin
  if p_plan not in ('basic', 'pro') then
    raise exception 'Unsupported school plan' using errcode = '22023';
  end if;
  if p_student_addon_blocks is null or p_student_addon_blocks < 0 or p_student_addon_blocks > 1000 then
    raise exception 'Student add-on blocks must be between 0 and 1000' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'school_admin' and status = 'active'
  ) then
    raise exception 'School administrator access required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.schools where id = p_school_id and status = 'active') then
    raise exception 'School not found or not active' using errcode = 'P0002';
  end if;

  if p_plan = 'basic' then
    v_base_amount := 50000;
    v_student_limit := 200;
    v_teacher_limit := 2;
  else
    v_base_amount := 120000;
    v_student_limit := 500;
    v_teacher_limit := 10;
  end if;
  v_addon_amount := p_student_addon_blocks * 5000;
  v_student_limit := v_student_limit + p_student_addon_blocks * 50;

  select count(*) filter (where role = 'student'),
         count(*) filter (where role = 'teacher')
    into v_student_count, v_teacher_count
  from public.school_seat_assignments
  where school_id = p_school_id and status = 'active';
  if v_student_count > v_student_limit then
    raise exception 'Current student seats exceed the selected plan capacity' using errcode = 'P0001';
  end if;
  if v_teacher_count > v_teacher_limit then
    raise exception 'Current teacher seats exceed the selected plan limit' using errcode = 'P0001';
  end if;

  v_coupon_code := nullif(upper(btrim(p_coupon_code)), '');
  if v_coupon_code is not null then
    select * into v_coupon
    from public.school_coupons
    where code = v_coupon_code
      and is_active
      and (expires_at is null or expires_at > now());
    if not found then
      raise exception 'School coupon is invalid, expired, or inactive' using errcode = 'P0001';
    end if;
    select count(*) into v_used_count
    from public.school_coupon_redemptions
    where coupon_id = v_coupon.id and status in ('reserved', 'redeemed');
    if v_coupon.max_uses is not null and v_used_count >= v_coupon.max_uses then
      raise exception 'School coupon has reached its usage limit' using errcode = 'P0001';
    end if;
    v_discount_percent := v_coupon.discount_percent;
    v_discount_amount := floor(v_base_amount * v_discount_percent / 100.0)::integer;
  end if;

  return jsonb_build_object(
    'plan', p_plan,
    'studentAddonBlocks', p_student_addon_blocks,
    'baseAmount', v_base_amount,
    'addonAmount', v_addon_amount,
    'discountPercent', v_discount_percent,
    'discountAmount', v_discount_amount,
    'totalAmount', v_base_amount - v_discount_amount + v_addon_amount
  );
end;
$$;

create or replace function public.create_school_billing_invoice(
  p_school_id uuid,
  p_actor_id uuid,
  p_plan text,
  p_student_addon_blocks integer,
  p_coupon_code text default null
)
returns public.school_billing_invoices
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_school public.schools%rowtype;
  v_coupon public.school_coupons%rowtype;
  v_invoice public.school_billing_invoices%rowtype;
  v_quote jsonb;
  v_code text;
  v_used_count bigint;
begin
  select * into v_school
  from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or not active' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.school_memberships
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'school_admin' and status = 'active'
  ) then
    raise exception 'School administrator access required' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.school_billing_invoices
    where school_id = p_school_id and status = 'pending'
  ) then
    raise exception 'A school invoice is already awaiting payment' using errcode = 'P0001';
  end if;

  v_code := nullif(upper(btrim(p_coupon_code)), '');
  if v_code is not null then
    select * into v_coupon
    from public.school_coupons
    where code = v_code
    for update;
    if not found or not v_coupon.is_active
      or (v_coupon.expires_at is not null and v_coupon.expires_at <= now()) then
      raise exception 'School coupon is invalid, expired, or inactive' using errcode = 'P0001';
    end if;
    select count(*) into v_used_count
    from public.school_coupon_redemptions
    where coupon_id = v_coupon.id and status in ('reserved', 'redeemed');
    if v_coupon.max_uses is not null and v_used_count >= v_coupon.max_uses then
      raise exception 'School coupon has reached its usage limit' using errcode = 'P0001';
    end if;
  end if;

  v_quote := public.quote_school_billing(
    p_school_id, p_actor_id, p_plan, p_student_addon_blocks, v_code
  );
  insert into public.school_billing_invoices (
    school_id, payer_id, plan, student_addon_blocks, base_amount, addon_amount,
    discount_percent, discount_amount, total_amount, coupon_id
  )
  values (
    p_school_id, p_actor_id, p_plan, p_student_addon_blocks,
    (v_quote->>'baseAmount')::integer,
    (v_quote->>'addonAmount')::integer,
    (v_quote->>'discountPercent')::integer,
    (v_quote->>'discountAmount')::integer,
    (v_quote->>'totalAmount')::integer,
    v_coupon.id
  )
  returning * into v_invoice;

  if v_coupon.id is not null then
    insert into public.school_coupon_redemptions (coupon_id, invoice_id, school_id)
    values (v_coupon.id, v_invoice.id, p_school_id);
  end if;
  return v_invoice;
end;
$$;

create or replace function public.complete_school_billing_invoice(
  p_invoice_id uuid,
  p_paid_at timestamptz default now(),
  p_provider_ref text default null
)
returns public.school_billing_invoices
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invoice public.school_billing_invoices%rowtype;
  v_school public.schools%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_student_limit integer;
  v_teacher_limit integer;
  v_student_count bigint;
  v_teacher_count bigint;
begin
  if p_paid_at is null then
    raise exception 'Payment timestamp is required' using errcode = '22023';
  end if;
  select * into v_invoice from public.school_billing_invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'School invoice not found' using errcode = 'P0002'; end if;
  if v_invoice.status = 'paid' then return v_invoice; end if;
  if v_invoice.status <> 'pending' then
    raise exception 'School invoice is not payable' using errcode = 'P0001';
  end if;
  if v_invoice.total_amount > 0 and (
    p_provider_ref is null
    or (
      v_invoice.provider_ref is distinct from p_provider_ref
      and not exists (
        select 1 from public.payments
        where provider = 'paystack'
          and provider_ref = p_provider_ref
          and metadata->>'school_invoice_id' = v_invoice.id::text
      )
    )
  ) then
    raise exception 'Verified Paystack payment does not match the school invoice' using errcode = 'P0001';
  end if;

  select * into v_school from public.schools
  where id = v_invoice.school_id and status = 'active' for update;
  if not found then raise exception 'School not found or not active' using errcode = 'P0002'; end if;

  if v_invoice.plan = 'basic' then
    v_student_limit := 200 + v_invoice.student_addon_blocks * 50;
    v_teacher_limit := 2;
  else
    v_student_limit := 500 + v_invoice.student_addon_blocks * 50;
    v_teacher_limit := 10;
  end if;
  select count(*) filter (where role = 'student'),
         count(*) filter (where role = 'teacher')
    into v_student_count, v_teacher_count
  from public.school_seat_assignments
  where school_id = v_invoice.school_id and status = 'active';
  if v_student_count > v_student_limit or v_teacher_count > v_teacher_limit then
    raise exception 'Current paid seats exceed this invoice capacity' using errcode = 'P0001';
  end if;

  select greatest(coalesce(max(ends_at), p_paid_at), p_paid_at)
    into v_start
  from public.school_partnership_entitlements
  where school_id = v_invoice.school_id and status = 'active';
  v_end := v_start + interval '90 days';

  insert into public.school_partnership_entitlements (
    school_id, plan, status, starts_at, ends_at, student_addon_blocks,
    granted_by, grant_reason, invoice_id
  )
  values (
    v_invoice.school_id, v_invoice.plan, 'active', v_start, v_end,
    v_invoice.student_addon_blocks, v_invoice.payer_id,
    'Paid school invoice ' || v_invoice.id::text, v_invoice.id
  );

  update public.school_billing_invoices
  set status = 'paid',
      paid_at = p_paid_at,
      provider_ref = coalesce(provider_ref, p_provider_ref),
      term_starts_at = v_start,
      term_ends_at = v_end
  where id = v_invoice.id
  returning * into v_invoice;

  if v_invoice.coupon_id is not null then
    update public.school_coupon_redemptions
    set status = 'redeemed', redeemed_at = p_paid_at
    where invoice_id = v_invoice.id and status = 'reserved';
    if not found then
      raise exception 'School coupon reservation is missing' using errcode = 'P0001';
    end if;
  end if;
  return v_invoice;
end;
$$;

create or replace function public.fail_school_billing_invoice(p_invoice_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invoice public.school_billing_invoices%rowtype;
begin
  select * into v_invoice from public.school_billing_invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'School invoice not found' using errcode = 'P0002'; end if;
  if v_invoice.status <> 'pending' then return false; end if;
  update public.school_billing_invoices set status = 'failed' where id = p_invoice_id;
  update public.school_coupon_redemptions
  set status = 'released', released_at = now()
  where invoice_id = p_invoice_id and status = 'reserved';
  return true;
end;
$$;

create or replace function public.refund_school_billing_invoice(p_invoice_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_invoice public.school_billing_invoices%rowtype;
begin
  select * into v_invoice from public.school_billing_invoices
  where id = p_invoice_id for update;
  if not found then raise exception 'School invoice not found' using errcode = 'P0002'; end if;
  if v_invoice.status = 'refunded' then return false; end if;
  if v_invoice.status <> 'paid' then
    raise exception 'Only paid school invoices can be refunded' using errcode = 'P0001';
  end if;

  update public.school_billing_invoices
  set status = 'refunded', refunded_at = now()
  where id = p_invoice_id;

  update public.school_partnership_entitlements
  set status = 'revoked',
      revoked_at = now(),
      revoked_by = v_invoice.payer_id,
      revocation_reason = 'School invoice refunded by payment provider'
  where invoice_id = p_invoice_id and status = 'active';

  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = v_invoice.school_id
      and status = 'active'
      and invoice_id is distinct from p_invoice_id
  ) then
    update public.school_seat_assignments
    set status = 'revoked',
        revoked_at = now(),
        revoked_by = v_invoice.payer_id,
        revocation_reason = 'School invoice refunded by payment provider'
    where school_id = v_invoice.school_id and status = 'active';
  end if;
  return true;
end;
$$;

revoke all on function public.quote_school_billing(uuid, uuid, text, integer, text)
  from public, anon, authenticated;
revoke all on function public.create_school_billing_invoice(uuid, uuid, text, integer, text)
  from public, anon, authenticated;
revoke all on function public.complete_school_billing_invoice(uuid, timestamptz, text)
  from public, anon, authenticated;
revoke all on function public.fail_school_billing_invoice(uuid)
  from public, anon, authenticated;
revoke all on function public.refund_school_billing_invoice(uuid)
  from public, anon, authenticated;
grant execute on function public.quote_school_billing(uuid, uuid, text, integer, text)
  to service_role;
grant execute on function public.create_school_billing_invoice(uuid, uuid, text, integer, text)
  to service_role;
grant execute on function public.complete_school_billing_invoice(uuid, timestamptz, text)
  to service_role;
grant execute on function public.fail_school_billing_invoice(uuid)
  to service_role;
grant execute on function public.refund_school_billing_invoice(uuid)
  to service_role;
