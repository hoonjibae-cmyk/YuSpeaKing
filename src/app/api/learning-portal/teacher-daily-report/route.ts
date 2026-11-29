import {NextResponse} from 'next/server';
import {createAdminClient} from '@/lib/supabase/admin';
import {reportServiceClasses} from '@/lib/report-service-access';
import {staffDailyEvidence} from '@/lib/staff-daily-evidence';
const headers={'Cache-Control':'private, no-store'};
async function pages<T>(read:(from:number,to:number)=>PromiseLike<{data:T[]|null;count:number|null;error:unknown}>,max:number){
 const rows:T[]=[];let expected:number|null=null;
 for(;;){const r=await read(rows.length,rows.length+499);if(r.error||!r.data||r.count===null||r.count>max)throw Error('READ');expected??=r.count;
  rows.push(...r.data);if(rows.length===expected)return rows;if(!r.data.length||rows.length>expected||r.count!==expected)throw Error('INCOMPLETE');}
}
export async function POST(request:Request){try{
 const raw=await request.text();if(raw.length>5000)throw Error('INPUT');const input=JSON.parse(raw);
 const cutoff=String(input.cutoff||''),hi=Date.parse(cutoff);
 if(!Number.isFinite(hi)||new Date(hi).toISOString()!==cutoff||!cutoff.endsWith('T06:00:00.000Z')||hi>Date.now())throw Error('INPUT');
 const from=new Date(hi-86400000).toISOString().slice(0,10),until=new Date(hi+86400000).toISOString().slice(0,10);
 let groups;try{groups=await reportServiceClasses({...input,from,until});}catch{return NextResponse.json({error:'권한을 확인해 주세요.'},{status:403,headers});}
 if(!groups.length)return NextResponse.json({connected:false,students:[]},{headers});
 const db=createAdminClient(),students=await pages((lo,to)=>db.from('students').select('id,hr_student_id,approved_at',{count:'exact'}).eq('class_id',groups[0].id).eq('status','approved').order('id').range(lo,to),1000);
 const assignments=await pages((lo,to)=>db.from('assignments').select('id,title,created_at,due_date',{count:'exact'}).eq('class_id',groups[0].id).lt('created_at',cutoff).order('id').range(lo,to),3000);
 const submissions=students.length?await pages((lo,to)=>db.from('submissions').select('id,assignment_id,student_id,status,overall_score,created_at,updated_at',{count:'exact'}).in('student_id',students.map(s=>s.id)).lt('created_at',cutoff).order('id').range(lo,to),30000):[];
 return NextResponse.json({connected:true,students:staffDailyEvidence(students,assignments,submissions,cutoff)},{headers});
}catch{return NextResponse.json({error:'일일 기록 조회를 다시 시도해 주세요.'},{status:503,headers});}}
