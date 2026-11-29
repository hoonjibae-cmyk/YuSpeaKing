-- One receipt per student/request makes retries safe across both student apps.
create table public.coupon_redemptions (
  student_id uuid not null references public.students(id),
  request_id uuid not null,
  before_count integer not null check (before_count >= 0),
  before_reset_at timestamptz,
  redeemed_count integer not null check (redeemed_count > 0),
  remaining_count integer not null check (remaining_count >= 0),
  created_at timestamptz not null,
  primary key (student_id, request_id),
  check (before_count = redeemed_count + remaining_count)
);
alter table public.coupon_redemptions enable row level security;
revoke all on public.coupon_redemptions from public, anon, authenticated;
grant select, insert on public.coupon_redemptions to service_role;

create function public.redeem_student_coupons(
  p_student uuid, p_request uuid, p_expected_count integer,
  p_expected_goal integer, p_expected_reset_at timestamptz
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  s public.students%rowtype;
  previous public.coupon_redemptions%rowtype;
  coupon_goal integer;
  auto_count integer;
  total_count integer;
  remaining integer;
  cutoff timestamptz;
begin
  if p_student is null or p_request is null or p_expected_count is null
     or p_expected_count < 0 or p_expected_goal is null
     or p_expected_goal not between 1 and 100 then
    raise exception 'INVALID_REDEMPTION';
  end if;

  -- The callers authenticate and resolve their own student ID on the server.
  -- This lock also serializes the existing special-coupon grants.
  select * into s from public.students where id = p_student and status = 'approved' for update;
  if not found then raise exception 'STUDENT_NOT_FOUND'; end if;

  select * into previous from public.coupon_redemptions
    where student_id = p_student and request_id = p_request;
  if found then
    if previous.before_count <> p_expected_count
       or previous.redeemed_count <> p_expected_goal
       or previous.before_reset_at is distinct from p_expected_reset_at then
      raise exception 'REQUEST_CONFLICT';
    end if;
    return jsonb_build_object('requestId', p_request, 'redeemed', previous.redeemed_count,
      'remaining', previous.remaining_count, 'redeemedAt', previous.created_at);
  end if;

  select greatest(1, coalesce(t.coupon_goal, 25)) into coupon_goal
    from public.classes c join public.teachers t on t.id = c.teacher_id
    where c.id = s.class_id for share of t;
  if not found then raise exception 'STUDENT_NOT_FOUND'; end if;

  cutoff := clock_timestamp();
  select count(*)::integer into auto_count from public.submissions sub
    where sub.student_id = p_student and sub.status = 'evaluated' and sub.completeness >= 90
      and (s.coupons_reset_at is null or sub.created_at > s.coupons_reset_at)
      and sub.created_at <= cutoff;
  total_count := auto_count + greatest(0, coalesce(s.bonus_coupons, 0))
    + greatest(0, coalesce(s.carried_coupons, 0));

  -- A second tab/new request must confirm a fresh balance, even if enough remain.
  if total_count <> p_expected_count or coupon_goal <> p_expected_goal
     or s.coupons_reset_at is distinct from p_expected_reset_at then
    raise exception 'COUPON_STATE_CHANGED';
  end if;
  if total_count < coupon_goal then raise exception 'INSUFFICIENT_COUPONS'; end if;

  remaining := total_count - coupon_goal;
  update public.students set coupons_reset_at = cutoff, bonus_coupons = 0,
    carried_coupons = remaining where id = p_student;
  insert into public.coupon_redemptions
    (student_id, request_id, before_count, before_reset_at, redeemed_count, remaining_count, created_at)
    values (p_student, p_request, total_count, s.coupons_reset_at, coupon_goal, remaining, cutoff);
  return jsonb_build_object('requestId', p_request, 'redeemed', coupon_goal,
    'remaining', remaining, 'redeemedAt', cutoff);
end $$;

revoke all on function public.redeem_student_coupons(uuid, uuid, integer, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.redeem_student_coupons(uuid, uuid, integer, integer, timestamptz)
  to service_role;
