import 'server-only';
import {createHmac,randomUUID} from 'node:crypto';
// The legacy bot token is used only for directory lookup. All writes go through
// the existing Maeil bot; there is deliberately no legacy webhook fallback.
type ReportImage={pngBase64:string;filename:string;title:string;comment:string};
async function deliver(userId:string,text:string,image?:ReportImage){
 const key=process.env.MAEIL_SLACK_RELAY_SECRET;if(!key)throw Error('MAEIL_SLACK_NOT_CONFIGURED');
 const body=JSON.stringify({id:randomUUID(),at:Date.now(),userId,text,...(image?{image}:{})});
 const signature=createHmac('sha256',key).update('speaking-staff-notice:'+body).digest('hex');
 const r=await fetch('https://voca.yussam.com/api/internal/speaking-staff-notice',{method:'POST',headers:{'Content-Type':'application/json','x-maeil-signature':signature},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(image?150000:40000)});
 const data=await r.json();
 if(!r.ok||data.ok!==true)throw Error('MAEIL_SLACK_DELIVERY_UNCONFIRMED');
 return data as {format?:'image'|'text';fallbackReason?:string};
}
export async function sendMaeilNotice(userId:string,text:string){
 await deliver(userId,text);
}
export async function sendMaeilReportImage(userId:string,png:ArrayBuffer,opts:{filename:string;title:string;comment:string;fallbackText:string}):Promise<{fellBackTo?:string}>{
 // An oversized image has not been sent; the full text is a safe fallback.
 if(png.byteLength>2_500_000){await sendMaeilNotice(userId,opts.fallbackText);return{fellBackTo:'이미지 용량 제한으로 전체 텍스트 발송'};}
 const result=await deliver(userId,opts.fallbackText,{pngBase64:Buffer.from(png).toString('base64'),filename:opts.filename,title:opts.title,comment:opts.comment});
 // No fallback on timeout: Slack may already have published the image.
 if(result.format==='image')return{};
 if(result.format==='text'&&result.fallbackReason)return{fellBackTo:'이미지 업로드 실패로 전체 텍스트 발송'};
 throw Error('MAEIL_SLACK_IMAGE_RECEIPT_UNCONFIRMED');
}
