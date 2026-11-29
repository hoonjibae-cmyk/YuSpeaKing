import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';
const purpose='maeil-staff-weekly:';
export function weeklySignature(raw:string){const secret=process.env.MAEIL_SLACK_RELAY_SECRET;if(!secret)throw Error('WEEKLY_RELAY_CONFIG');return createHmac('sha256',secret).update(purpose+raw).digest('hex');}
export function verifyWeeklyRequest(raw:string,signature:string|null){
 if(raw.length>8000||!signature||!/^[a-f0-9]{64}$/.test(signature))return null;
 try{if(!timingSafeEqual(Buffer.from(signature),Buffer.from(weeklySignature(raw))))return null;const input=JSON.parse(raw);return Number.isFinite(input.at)&&Math.abs(Date.now()-input.at)<=60000?input:null;}catch{return null;}
}
