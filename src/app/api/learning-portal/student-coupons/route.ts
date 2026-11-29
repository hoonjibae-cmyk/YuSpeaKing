import {NextRequest,NextResponse} from 'next/server';
import {verifyPortalIdentity} from '@/lib/learning-portal-report';
import {createAdminClient} from '@/lib/supabase/admin';
import {CouponRedemptionError, parseCouponRedemption, redeemStudentCoupons} from '@/lib/coupon-redemption';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};
export async function GET(request:NextRequest){try{
 const identity=await verifyPortalIdentity(request.headers.get('authorization')),db=createAdminClient();if(identity.isTest&&!process.env.PORTAL_TEST_SPEAKING_STUDENT)throw Error('TEST_NOT_LINKED');
 const student=await db.from('students').select('id,class_id,status,hr_student_id,coupons_reset_at,bonus_coupons,carried_coupons').eq(identity.isTest?'id':'hr_student_id',identity.isTest?process.env.PORTAL_TEST_SPEAKING_STUDENT:identity.cardId).maybeSingle();
 const s=student.data;if(student.error||!s||s.status!=='approved'||(identity.isTest&&s.hr_student_id!==null))return NextResponse.json({error:'연결된 쿠폰 계정이 없습니다.'},{status:404,headers});
 const c=await db.from('classes').select('teacher_id').eq('id',s.class_id).single();if(c.error||!c.data)throw Error('CLASS_READ');
 const teacher=await db.from('teachers').select('coupon_goal,coupon_reward_text').eq('id',c.data.teacher_id).maybeSingle();if(teacher.error)throw Error('TEACHER_READ');
 let query=db.from('submissions').select('id',{head:true,count:'exact'}).eq('student_id',s.id).eq('status','evaluated').gte('completeness',90);if(s.coupons_reset_at)query=query.gt('created_at',s.coupons_reset_at);const coupons=await query;if(coupons.error||coupons.count===null)throw Error('COUPON_READ');
 const events=await db.from('special_coupon_events').select('id,amount,reason,created_at').eq('student_id',s.id).order('created_at',{ascending:false}).limit(30);if(events.error)throw Error('COUPON_HISTORY_READ');
 const auto=coupons.count,bonus=Math.max(0,s.bonus_coupons??0),carried=Math.max(0,s.carried_coupons??0);return NextResponse.json({count:auto+bonus+carried,auto,bonus,carried,resetAt:s.coupons_reset_at??null,history:events.data,goal:Math.max(1,teacher.data?.coupon_goal??25),reward:teacher.data?.coupon_reward_text?.trim()||''},{headers});
 }catch{return NextResponse.json({error:'쿠폰 현황을 확인하지 못했습니다.'},{status:503,headers});}}

export async function POST(request: NextRequest) {
  try {
    // The bearer is verified against the active Student Card account, never a body/query ID.
    const identity = await verifyPortalIdentity(request.headers.get('authorization'));
    if (identity.isTest && !process.env.PORTAL_TEST_SPEAKING_STUDENT) throw Error('TEST_NOT_LINKED');
    const raw = await request.text();
    if (raw.length > 2000) throw new CouponRedemptionError('요청 내용을 확인해 주세요.', 400);
    let value: unknown;
    try { value = JSON.parse(raw); } catch { throw new CouponRedemptionError('요청 내용을 확인해 주세요.', 400); }
    const input = parseCouponRedemption(value);
    const db = createAdminClient();
    const student = await db.from('students').select('id,status,hr_student_id')
      .eq(identity.isTest ? 'id' : 'hr_student_id', identity.isTest ? process.env.PORTAL_TEST_SPEAKING_STUDENT : identity.cardId).maybeSingle();
    if (student.error || !student.data || student.data.status !== 'approved'
      || (identity.isTest && student.data.hr_student_id !== null)) {
      return NextResponse.json({error:'연결된 쿠폰 계정이 없습니다.'}, {status:404, headers});
    }
    return NextResponse.json(await redeemStudentCoupons(db, student.data.id, input), {headers});
  } catch (error) {
    return NextResponse.json({error: error instanceof CouponRedemptionError ? error.message : '쿠폰 교환 결과를 확인하지 못했습니다. 같은 화면에서 다시 확인해 주세요.'},
      {status: error instanceof CouponRedemptionError ? error.status : 503, headers});
  }
}
