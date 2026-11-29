import 'server-only';
import {kstWeekWindow} from './date';
import {weeklySignature} from './maeil-weekly-auth';
export interface SendResult{sentTo:number;alreadySent?:number;deferred?:number;range:string;classes:number;fellBackTo?:string}
export function weeklyFrom(offset=1){const {startUtc}=kstWeekWindow(offset);return new Date(Date.parse(startUtc)+9*3600000).toISOString().slice(0,10);}
export async function requestMaeilWeekly(action:'preview'|'send-management',offset=1,page=0){
 const raw=JSON.stringify({action,from:weeklyFrom(offset),page,at:Date.now()});
 const response=await fetch('https://voca.yussam.com/api/internal/maeil-weekly-report',{method:'POST',headers:{'Content-Type':'application/json','x-maeil-signature':weeklySignature(raw)},body:raw,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(270000)});
 if(!response.ok)throw Error('통합 주간 리포트 준비를 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');return response;
}
// Manual sends keep management recipients; the central worker owns teacher scheduling.
export async function sendWeeklySummary(offset=1):Promise<SendResult>{return (await requestMaeilWeekly('send-management',offset)).json();}
