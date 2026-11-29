import 'server-only';
import {createHmac,randomUUID} from 'node:crypto';
// The legacy bot token is used only for directory lookup. All writes go through
// the existing Maeil bot; there is deliberately no legacy webhook fallback.
export async function sendMaeilNotice(userId:string,text:string){
 const key=process.env.MAEIL_SLACK_RELAY_SECRET;if(!key)throw Error('MAEIL_SLACK_NOT_CONFIGURED');
 const body=JSON.stringify({id:randomUUID(),at:Date.now(),userId,text});
 const signature=createHmac('sha256',key).update('speaking-staff-notice:'+body).digest('hex');
 const r=await fetch('https://voca.yussam.com/api/internal/speaking-staff-notice',{method:'POST',headers:{'Content-Type':'application/json','x-maeil-signature':signature},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(40000)});
 if(!r.ok||(await r.json()).ok!==true)throw Error('MAEIL_SLACK_DELIVERY_UNCONFIRMED');
}
