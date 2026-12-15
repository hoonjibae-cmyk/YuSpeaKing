"use client";
import {useEffect,useState,useSyncExternalStore} from 'react';import {usePathname} from 'next/navigation';
const PORTAL='https://learning.yussam.com';
const subscribe=()=>()=>{};
const browserCookies=()=>document.cookie;
const noCookies=()=>'';
export default function MaeilShell({app,initialEnabled=false}:{app:'speaking'|'voca';initialEnabled?:boolean}){
 const path=usePathname(),preview=path==='/learning-portal/student-preview',studentRoute=!/^\/(admin|teacher|login|guide|account)(\/|$)/.test(path);
 const cookies=useSyncExternalStore(subscribe,preview?noCookies:browserCookies,noCookies);
 const embedded=useSyncExternalStore(subscribe,()=>window.self!==window.top,()=>false);
 const [practicePrograms,setPrograms]=useState<string[]>([app]);
 const allowed=(cookies.split('; ').find(c=>c.startsWith('maeil_programs='))?.split('=')[1]||'').split('.').filter(p=>['speaking','voca','review'].includes(p));
 const programs=preview?practicePrograms:allowed.includes(app)?allowed:[app];
 const integrated=useSyncExternalStore(subscribe,()=>document.cookie.split('; ').includes('maeil_ui=1'),()=>initialEnabled);
 const enabled=preview||studentRoute&&integrated;
 useEffect(()=>{if(enabled){document.documentElement.dataset.maeilApp=app;document.title="소리 내어 읽기 · 매일 러닝";}else delete document.documentElement.dataset.maeilApp;return()=>{delete document.documentElement.dataset.maeilApp;};},[path,enabled,app]);
 useEffect(()=>{
  if(!preview)return;
  const update=(event:MessageEvent)=>{if(event.origin===PORTAL&&event.source===window.parent&&event.data?.type==='maeil-preview-start'&&Array.isArray(event.data.payload?.programs))setPrograms(event.data.payload.programs);};
  window.addEventListener('message',update);return()=>window.removeEventListener('message',update);
 },[preview]);
 if(!enabled)return null;return <><header className="maeil-shell program-header"><a target={embedded&&!preview?'_top':undefined} className="maeil-identity" href={preview?"#practice":PORTAL+'/portal'} data-practice-path={preview?PORTAL+'/portal':undefined} aria-label="매일 러닝 학습 홈"><img src="/maeil-crown.svg" alt="목동유쌤영어 왕관"/><span><strong>매일 러닝</strong><small>MY DAILY LEARNING</small></span></a><nav className="maeil-program-switcher" aria-label="학습 프로그램">{(['speaking','voca','review'] as const).filter(id=>programs.includes(id)).map(id=>id===app?<span key={id} aria-current="page">{{speaking:'유스피킹',voca:'하루보카',review:'하루리뷰'}[id]}</span>:<a key={id} target={embedded&&!preview?'_top':undefined} href={preview?"#practice":PORTAL+'/go/'+id} data-practice-path={preview?PORTAL+'/go/'+id:undefined}>{{speaking:'유스피킹',voca:'하루보카',review:'하루리뷰'}[id]}</a>)}</nav><nav className="maeil-primary-nav" aria-label="유스피킹 메뉴">{[{href:'/student/home',label:'남은 과제',icon:'M9 5H7a2 2 0 0 0-2 2v13h14V7a2 2 0 0 0-2-2h-2 M9 3h6v4H9z M9 13l2 2 4-4'},{href:'/student/past',label:'지난 과제',icon:'M3 7h18v14H3z M3 3h18v4H3z M9 12h6'},{href:'/student/history',label:'내 기록',icon:'M4 3v18h17 M8 16l4-5 4 2 4-7'}].map(item=><a key={item.href} href={preview?"#practice":item.href} data-practice-path={preview?item.href:undefined} aria-current={path===item.href||(item.href==='/student/history'&&path.startsWith(item.href))?'page':undefined}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.icon}/></svg><span>{item.label}</span></a>)}</nav><a target={embedded&&!preview?'_top':undefined} className="maeil-guide" href={preview?"#practice":PORTAL+'/guide'} data-practice-path={preview?PORTAL+'/guide':undefined}>사용법</a></header><div className="maeil-context"><a target={embedded&&!preview?'_top':undefined} href={preview?"#practice":PORTAL+'/portal'} data-practice-path={preview?PORTAL+'/portal':undefined}>← 매일 러닝으로</a></div></>;
}
