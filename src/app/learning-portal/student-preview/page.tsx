"use client";
import {useEffect,useRef,useState} from "react";
import {SpeakingPractice,type SpeakingMaterial} from "@/components/SpeakingPractice";
import {tellPreview,useStaffPreview,type PreviewState} from "@/components/use-staff-preview";

type Assignment=Omit<SpeakingMaterial,"id">&{due_date:string|null};
import WordHighlights from "@/components/WordHighlights";
import {staffSample as sample,type PracticeScore} from "@/lib/staff-sample";

const portal="https://learning.yussam.com";
async function grade(wav:Blob,signal:AbortSignal):Promise<PracticeScore>{
 const audio=await wav.arrayBuffer();
 const id=crypto.randomUUID();
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error("연습을 종료했어요."));return;}
  const timeout=setTimeout(cancel,280000);
  function clear(){
   clearTimeout(timeout);
   window.removeEventListener("message",receive);
   signal.removeEventListener("abort",cancel);
  }
  function cancel(){
   clear();
   window.parent.postMessage({type:"maeil-preview-cancel",id},portal);
   reject(Error("채점이 중단됐어요. 다시 시도해 주세요."));
  }
  function receive(e:MessageEvent){
   if(e.source!==window.parent||e.origin!==portal||e.data?.type!=="maeil-preview-score"||e.data?.id!==id)return;
   clear();
   if(!Number.isFinite(e.data.result?.pronunciation))reject(Error(e.data.error||"채점에 실패했어요. 다시 시도해 주세요."));
   else resolve(e.data.result);
  }
  signal.addEventListener("abort",cancel,{once:true});
  window.addEventListener("message",receive);
  window.parent.postMessage({type:"maeil-preview-assess",id,audio},portal,[audio]);
 });
}

function Result({result,retry,back}:{result:PracticeScore;retry:()=>void;back:()=>void}){
 const {pronunciation,accuracy,fluency,completeness,prosody,truncated,words,alignmentOnly}=result;
 const metrics=alignmentOnly?[["단어 일치율",accuracy],["완성도",completeness]]:[["정확도",accuracy],["유창성",fluency],["완성도",completeness],["억양",prosody]];
 const practice=(words??[]).filter(w=>w.errorType!=="Insertion"&&w.accuracy<75).sort((a,b)=>a.accuracy-b.accuracy);
 const focus=Array.from(new Set(practice.map(w=>w.word))).slice(0,4);
 return <section className="mt-4 space-y-4">
  <div className="rounded-2xl bg-brand-light p-5 text-brand" role="status">
   <h1 className="text-sm font-bold">연습 채점 결과</h1>
   <p className="mt-1 text-3xl font-bold">{pronunciation}점</p>
   <dl className="mt-4 grid grid-cols-2 gap-2">
    {metrics.map(([name,value])=>value!=null&&<div key={name} className="flex justify-between gap-1 rounded-xl bg-white p-2 text-sm"><dt>{name}</dt><dd className="font-bold">{value}</dd></div>)}
   </dl>
   {alignmentOnly&&<p className="mt-3 text-sm">음성 인식 결과를 지문과 비교한 참고 점수예요.</p>}
   {truncated&&<p className="mt-3 text-sm">음성 인식이 중간에 끊겨 완성도를 정확히 확인할 수 없어요.</p>}
  </div>
  <p className="text-sm leading-relaxed">{focus.length?focus.join(", ")+" 부분을 천천히 듣고 문장 안에서 다시 읽어 보세요.":"이번에는 문장의 강세와 호흡에 집중해 다시 읽어 보세요."}</p>
  <WordHighlights words={words}/>
  <p className="text-xs text-slate-500">녹음과 점수는 저장하지 않아요. 화면을 나가면 결과가 사라져요.</p>
  <button type="button" onClick={retry} className="w-full min-h-12 rounded-xl bg-brand text-white">다시 녹음하기</button>
  <button type="button" onClick={back} className="w-full min-h-11 text-brand">과제 목록으로</button>
 </section>;
}
export default function Preview(){
 const data=useStaffPreview<Assignment>("speaking");
 return data?<PracticeScreen data={data}/>:<main className="p-6">매일 러닝의 학생 화면 미리보기에서 열어 주세요.</main>;
}
function PracticeScreen({data}:{data:PreviewState<Assignment>}){
 const assignment=data.assignment||sample;
 const [view,setView]=useState(data.entry==="study"?"study":"list");
 const [done,setDone]=useState(!!data.completed.speaking);
 const pending=useRef<AbortController|null>(null);
 const [result,setResult]=useState<PracticeScore|null>(null);
 const past=Boolean(assignment.due_date&&assignment.due_date<data.today);
 useEffect(()=>{
  const leave=()=>{pending.current?.abort();setResult(null);};
  const back=(e:Event)=>{leave();setView((e as CustomEvent<string>).detail);};
  window.addEventListener("pagehide",leave);
  window.addEventListener("preview-list",back);
  return ()=>{pending.current?.abort();window.removeEventListener("preview-list",back);window.removeEventListener("pagehide",leave);};
 },[]);
 useEffect(()=>{window.scrollTo(0,0);},[view,result]);
 if(view==="study")return <main className="mx-auto max-w-lg px-6 py-8">
  <button type="button" className="min-h-11 text-sm text-slate-500 hover:underline" onClick={()=>{pending.current?.abort();setResult(null);setView(past||done?"past":"list");}}>← 과제 목록</button>
  {result?<Result result={result} retry={()=>setResult(null)} back={()=>{setResult(null);setView("past");}}/>:<>
   <p className="rounded-xl bg-brand-light p-3 text-sm leading-relaxed text-brand">최대 2분까지 녹음할 수 있어요. 연습 채점 시 음성을 분석하고 녹음과 결과는 저장하지 않아요.</p>
   <SpeakingPractice assignment={{...assignment,id:"staff-preview"}} isPast={false} alreadySubmitted={false} remainingAttempts={1}
    practiceAudio={!data.assignment?sample.sample_audio_url:undefined}
    onPracticeComplete={async wav=>{
     if(!data.canAssess)throw Error("새 미리보기 창에서 채점을 시작해 주세요.");
     const request=new AbortController();pending.current=request;
     try{
      const scores=await grade(wav,request.signal);
      if(!request.signal.aborted){setResult(scores);setDone(true);tellPreview("done");}
     }finally{if(pending.current===request)pending.current=null;}
    }}/>
  </>} </main>;
 const visible=view==="past"?past||done:!(past||done);
 return <main className="mx-auto max-w-lg px-6 py-10">
  <h1 className="text-xl font-bold text-brand">{view==="past"?"지난 과제":"오늘의 스피킹"}</h1>
  <section className="mt-6 space-y-3">
   {visible?<button type="button" onClick={()=>setView("study")} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-brand hover:shadow-sm">
    <span className="min-w-0 break-words"><span className="font-semibold">{assignment.title}</span>
     {assignment.due_date&&<span className="mt-1 block text-xs text-slate-500">마감 {assignment.due_date}</span>}</span>
    <span className="shrink-0 rounded-full bg-brand-light px-3 py-1 text-xs font-medium text-brand">{done?"다시 연습":past?"연습하기":"시작하기"}</span>
   </button>:<p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{view==="past"?"지난 과제가 없어요.":"진행 중인 과제가 없어요."}</p>}
   <button type="button" className="min-h-11 text-sm font-medium text-brand" onClick={()=>setView(view==="past"?"list":"past")}>{view==="past"?"← 남은 과제":"지난 과제 보기 →"}</button>
  </section>
 </main>;
}
