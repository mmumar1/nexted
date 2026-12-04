alter table public.school_coupons
  drop constraint if exists school_coupons_discount_percent_check;

alter table public.school_coupons
  add constraint school_coupons_discount_percent_check
  check (discount_percent in (50, 60, 100));
