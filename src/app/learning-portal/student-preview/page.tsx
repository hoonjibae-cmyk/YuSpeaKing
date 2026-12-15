"use client";
import {useEffect,useState} from "react";
import {SpeakingPractice,type SpeakingMaterial} from "@/components/SpeakingPractice";
import {tellPreview,useStaffPreview,type PreviewState} from "@/components/use-staff-preview";

type Assignment=Omit<SpeakingMaterial,"id">&{due_date:string|null};
const sample:Assignment={
 title:"The Little Bird",passage_text:"The little bird opens its wings and flies over the green garden.",
 sample_audio_url:"/portal-preview/normal.mp3",sample_audio_slow_url:"/portal-preview/slow.mp3",
 sample_voice:"en-US-Wavenet-F",due_date:null,
};
export default function Preview(){
 const data=useStaffPreview<Assignment>("speaking");
 return data?<PracticeScreen data={data}/>:<main className="p-6">매일 러닝의 학생 화면 미리보기에서 열어 주세요.</main>;
}
function PracticeScreen({data}:{data:PreviewState<Assignment>}){
 const assignment=data.assignment||sample;
 const [view,setView]=useState(data.entry==="study"?"study":"list");
 const [done,setDone]=useState(!!data.completed.speaking);
 const past=Boolean(assignment.due_date&&assignment.due_date<data.today);
 useEffect(()=>{
  const back=(e:Event)=>setView((e as CustomEvent<string>).detail);
  window.addEventListener("preview-list",back);
  return ()=>window.removeEventListener("preview-list",back);
 },[]);
 useEffect(()=>{window.scrollTo(0,0);},[view]);
 if(view==="study")return <main className="mx-auto max-w-lg px-6 py-8">
  <button type="button" className="min-h-11 text-sm text-slate-500 hover:underline" onClick={()=>setView(past||done?"past":"list")}>← 과제 목록</button>
  <SpeakingPractice assignment={{...assignment,id:"staff-preview"}} isPast={past} alreadySubmitted={false} remainingAttempts={1}
   onPracticeComplete={async()=>{setDone(true);tellPreview("done");}}/>
 </main>;
 const visible=view==="past"?past||done:!(past||done);
 return <main className="mx-auto max-w-lg px-6 py-10">
  <h1 className="text-xl font-bold text-brand">{view==="past"?"지난 과제":"오늘의 스피킹"}</h1>
  <section className="mt-6 space-y-3">
   {visible?<button type="button" onClick={()=>setView("study")} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-brand hover:shadow-sm">
    <span className="min-w-0 break-words"><span className="font-semibold">{assignment.title}</span>
     {assignment.due_date&&<span className="mt-1 block text-xs text-slate-500">마감 {assignment.due_date}</span>}</span>
    <span className="shrink-0 rounded-full bg-brand-light px-3 py-1 text-xs font-medium text-brand">{past?"다시 듣기":done?"연습 완료":"시작하기"}</span>
   </button>:<p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{view==="past"?"지난 과제가 없어요.":"진행 중인 과제가 없어요."}</p>}
   <button type="button" className="min-h-11 text-sm font-medium text-brand" onClick={()=>setView(view==="past"?"list":"past")}>{view==="past"?"← 남은 과제":"지난 과제 보기 →"}</button>
  </section>
 </main>;
}
