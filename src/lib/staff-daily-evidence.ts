type Student={id:string;hr_student_id:string|null;approved_at:string|null};
type Assignment={id:string;title:string;created_at:string;due_date:string|null};
type Submission={id:string;assignment_id:string;student_id:string;status:string;overall_score:number|null;created_at:string;updated_at:string};
const day=(s:string)=>new Date(Date.parse(s)+9*3600000).toISOString().slice(0,10);
export function staffDailyEvidence(students:Student[],assignments:Assignment[],submissions:Submission[],cutoff:string){
 const hi=Date.parse(cutoff),lo=hi-86400000,today=day(cutoff);
 return students.filter(s=>s.approved_at&&Date.parse(s.approved_at)<hi).map(s=>{
  const tasks=assignments.filter(a=>Date.parse(a.created_at)<hi&&(a.due_date?.slice(0,10)||day(a.created_at))>=day(s.approved_at!));
  const due=tasks.filter(a=>(a.due_date?.slice(0,10)||day(a.created_at))<today);
  // created_at is the original submission time; evaluation updates and retries
  // must not turn one completed assignment into a second day's new completion.
  const records=new Map(submissions.filter(r=>r.student_id===s.id&&Date.parse(r.created_at)<hi&&['submitted','evaluating','evaluated','error'].includes(r.status)).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).map(r=>[r.assignment_id,r]));
  return {cardId:s.hr_student_id,assigned:due.length,finished:due.filter(a=>records.has(a.id)).length,hasTasks:tasks.length>0,
   activity:tasks.flatMap(a=>{const r=records.get(a.id);return r&&Date.parse(r.created_at)>=lo?[{id:a.id,title:a.title,score:r.status==='evaluated'&&Date.parse(r.updated_at)<hi?r.overall_score:null}]:[];})};
 });
}
