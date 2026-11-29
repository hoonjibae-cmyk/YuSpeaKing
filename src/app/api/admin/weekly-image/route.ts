import {requireAdmin} from '@/lib/auth';
import {requestMaeilWeekly} from '@/lib/weekly-send';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=300;
export async function GET(request:Request){
 await requireAdmin();
 const params=new URL(request.url).searchParams,raw=Number(params.get('w')??1),offset=Number.isFinite(raw)?Math.min(8,Math.max(0,Math.trunc(raw))):1;
 const pageRaw=Number(params.get('page')??0),page=Number.isInteger(pageRaw)&&pageRaw>=0?pageRaw:0;
 const response=await requestMaeilWeekly('preview',offset,page),png=await response.arrayBuffer();
 if(params.has('page'))return new Response(png,{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store'}});
 const pages=Math.min(100,Number(response.headers.get('x-report-pages'))||1);
 const images=Array.from({length:pages},(_,i)=>'<img alt="매일러닝 통합 주간 리포트 '+(i+1)+' / '+pages+'" src="'+(i===0?'data:image/png;base64,'+Buffer.from(png).toString('base64'):'/api/admin/weekly-image?w='+offset+'&page='+i)+'" style="display:block;width:100%;max-width:1000px;height:auto;margin:0 auto 24px" loading="'+(i===0?'eager':'lazy')+'">').join('');
 return new Response('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>매일러닝 주간 통합 리포트</title></head><body style="margin:0;background:#f4f6fc">'+images+'</body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'}});
}
