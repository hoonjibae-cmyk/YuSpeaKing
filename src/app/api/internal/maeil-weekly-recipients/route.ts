import {verifyWeeklyRequest} from '@/lib/maeil-weekly-auth';
import {createAdminClient} from '@/lib/supabase/admin';
import {slackRecipientId} from '@/lib/slack';
export async function POST(request:Request){
 const input=verifyWeeklyRequest(await request.text(),request.headers.get('x-maeil-signature'));
 if(!input||!['recipients','legacy-accounts'].includes(input.action))return Response.json({ok:false},{status:401});
 try{
  if(input.action==='legacy-accounts'){
   const db=createAdminClient(),groups=await db.from('classes').select('id').is('archived_at',null);
   const links=await db.from('class_links').select('class_id,hr_class_id');
   if(groups.error||links.error)throw Error('LEGACY_CLASSES');
   const active=new Set(groups.data.map(c=>c.id)),mapped=new Map(links.data.filter(c=>active.has(c.class_id)).map(c=>[c.class_id,c.hr_class_id]));
   const students=[];let expected:number|undefined;
   for(let start=0;;start+=500){
    const r=await db.from('students').select('id,class_id,hr_student_id,approved_at',{count:'exact'}).eq('status','approved').is('withdrawn_at',null).not('hr_student_id','is',null).or('password_hash.not.is.null,pin_hash.not.is.null').order('id').range(start,start+499);
    if(r.error||r.count===null||r.count>10000)throw Error('LEGACY_ACCOUNTS');expected??=r.count;
    if(expected!==r.count)throw Error('LEGACY_CHANGED');
    students.push(...r.data);
    if(students.length===expected)break;if(!r.data.length||students.length>expected)throw Error('LEGACY_INCOMPLETE');
   }
   return Response.json({ok:true,students:students.filter(s=>mapped.has(s.class_id)&&s.approved_at).map(s=>({id:s.id,cardId:s.hr_student_id,cardClassId:mapped.get(s.class_id),approvedAt:s.approved_at}))},{headers:{'Cache-Control':'private, no-store'}});
  }
  const saved=await createAdminClient().from('app_settings').select('weekly_report_emails').eq('id',1).single();
  if(saved.error||!Array.isArray(saved.data?.weekly_report_emails))throw Error('SETTINGS_READ');
  const emails=Array.from(new Set(saved.data.weekly_report_emails.map((e:string)=>e.trim()).filter(Boolean))) as string[];
  const recipients=await Promise.all(emails.map(async email=>({slackId:await slackRecipientId(email),name:'운영 요약 수신자'})));
  return Response.json({ok:true,recipients},{headers:{'Cache-Control':'private, no-store'}});
 }catch{return Response.json({ok:false},{status:503});}
}
