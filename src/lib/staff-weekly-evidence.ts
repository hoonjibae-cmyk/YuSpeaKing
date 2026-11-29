type Student={id:string;hr_student_id:string|null;approved_at:string|null};
type Assignment={id:string;title:string;created_at:string;due_date:string|null};
type Submission={id:string;assignment_id:string;student_id:string;status:string;overall_score:number|null;audio_seconds:number|null;created_at:string;updated_at:string};
const day=(s:string)=>new Date(Date.parse(s)+9*3600000).toISOString().slice(0,10);
export function staffWeeklyEvidence(students:Student[],assignments:Assignment[],submissions:Submission[],from:string,until:string){
 const lo=Date.parse(from+'T00:00:00+09:00'),hi=Date.parse(until+'T00:00:00+09:00');
 return students.filter(s=>s.approved_at&&Date.parse(s.approved_at)<hi).map(s=>{
  const tasks=assignments.filter(a=>Date.parse(a.created_at)<hi&&(a.due_date?.slice(0,10)||day(a.created_at))>=day(s.approved_at!));
  const due=tasks.filter(a=>{const d=a.due_date?.slice(0,10)||day(a.created_at);return d>=from&&d<until;});
  // Keep the first submission per assignment; re-evaluation/retry does not create new activity.
  const records=new Map(submissions.filter(r=>r.student_id===s.id&&Date.parse(r.created_at)<hi&&['submitted','evaluating','evaluated','error'].includes(r.status)).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id)).map(r=>[r.assignment_id,r]));
  const activity=tasks.flatMap(a=>{const r=records.get(a.id);return r&&Date.parse(r.created_at)>=lo?[{id:a.id,title:a.title,score:r.status==='evaluated'&&Date.parse(r.updated_at)<hi?r.overall_score:null,seconds:r.audio_seconds}]:[];});
  return {cardId:s.hr_student_id,assigned:due.length,assignedIds:due.map(a=>a.id),createdIds:tasks.filter(a=>Date.parse(a.created_at)>=lo).map(a=>a.id),finished:due.filter(a=>records.has(a.id)).length,hasTasks:due.length>0||activity.length>0,activity};
 });
}
