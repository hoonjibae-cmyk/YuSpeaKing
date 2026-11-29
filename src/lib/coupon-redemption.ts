import type { createAdminClient } from './supabase/admin';

export class CouponRedemptionError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export function parseCouponRedemption(value: unknown) {
  const input = value as Record<string, unknown> | null;
  if (!input || typeof input.requestId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.requestId)
    || !Number.isInteger(input.expectedCount) || Number(input.expectedCount) < 0 || Number(input.expectedCount) > 2147483647
    || !Number.isInteger(input.expectedGoal) || Number(input.expectedGoal) < 1 || Number(input.expectedGoal) > 100
    || !(input.resetAt === null || (typeof input.resetAt === 'string'
      && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.resetAt)
      && input.resetAt.length <= 40 && Number.isFinite(Date.parse(input.resetAt))))) {
    throw new CouponRedemptionError('쿠폰함을 새로 열고 다시 확인해 주세요.', 400);
  }
  return { requestId: input.requestId.toLowerCase(), expectedCount: Number(input.expectedCount),
    expectedGoal: Number(input.expectedGoal), resetAt: input.resetAt as string | null };
}

export async function redeemStudentCoupons(db: ReturnType<typeof createAdminClient>, studentId: string, value: unknown) {
  const input = parseCouponRedemption(value);
  const { data, error } = await db.rpc('redeem_student_coupons', {
    p_student: studentId, p_request: input.requestId, p_expected_count: input.expectedCount,
    p_expected_goal: input.expectedGoal, p_expected_reset_at: input.resetAt,
  });
  if (error) {
    if (['COUPON_STATE_CHANGED', 'REQUEST_CONFLICT'].includes(error.message)) {
      throw new CouponRedemptionError('쿠폰 현황이 바뀌었어요. 새로 확인한 뒤 데스크 선생님께 다시 보여 주세요.', 409);
    }
    if (error.message === 'INSUFFICIENT_COUPONS') throw new CouponRedemptionError('아직 교환할 쿠폰이 부족해요.', 409);
    if (error.message === 'STUDENT_NOT_FOUND') throw new CouponRedemptionError('연결된 쿠폰 계정을 확인해 주세요.', 404);
    throw new CouponRedemptionError('쿠폰 교환 결과를 확인하지 못했어요. 같은 화면에서 다시 확인해 주세요.', 503);
  }
  if (!data || data.requestId !== input.requestId || data.redeemed !== input.expectedGoal
    || data.remaining !== input.expectedCount - input.expectedGoal || data.remaining < 0
    || typeof data.redeemedAt !== 'string' || !Number.isFinite(Date.parse(data.redeemedAt))) {
    throw new CouponRedemptionError('쿠폰 교환 결과를 확인하지 못했어요. 같은 화면에서 다시 확인해 주세요.', 503);
  }
  return { requestId: input.requestId, redeemed: Number(data.redeemed), remaining: Number(data.remaining), redeemedAt: data.redeemedAt as string };
}
