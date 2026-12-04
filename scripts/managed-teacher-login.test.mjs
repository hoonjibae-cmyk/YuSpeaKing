import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const root=new URL('../',import.meta.url);
test('managed native login authenticates selected teacher, preserves return action and expires with delegation',async t=>{
 const originalFetch=globalThis.fetch;t.after(()=>globalThis.fetch=originalFetch);
 const userId='00000000-0000-4000-8000-000000000001';let managementView=true,allow=true;
 const staff=()=>({allowed:allow,empNo:'T1',email:'teacher@example.test',name:'가상 선생님',department:'교수부',supervisor:false,...(managementView?{managementView:true,delegatedBy:'M1',expiresAt:Date.now()+1700000}:{})});
 function response(data,status=200){const entries=new Map();return {data,status,cookies:{set:(name,value,options)=>entries.set(name,{value,...options}),get:name=>entries.get(name)}};}
 const NextResponse={json:(data,opt)=>response(data,opt?.status||200),redirect:(url)=>response({url:String(url)},307)};
 const admin={from(table){const rows=table==='teachers'?[{id:userId,email:'teacher@example.test',role:'teacher',status:'approved'}]:[{id:userId,work_email:'teacher@example.test',role:'teacher',is_active:true}];const q={select:()=>q,eq:()=>q,in:()=>q,limit:async()=>({data:rows,count:rows.length,error:null})};return q;},auth:{admin:{getUserById:async id=>{assert.equal(id,userId);return {data:{user:{id,email:'teacher@example.test'}}};},generateLink:async input=>{assert.equal(input.email,'teacher@example.test');return {data:{user:{id:userId},properties:{hashed_token:'synthetic-only'}}};}}}};
 const overrides={'server-only':{},'next/server':{NextResponse},'@/lib/supabase/admin':{createAdminClient:()=>admin},'@/lib/integrations/portal-staff-account':{ensurePortalStaffAccount:async()=>{}},'@supabase/ssr':{createServerClient:(_url,_key,options)=>({auth:{verifyOtp:async()=>{options.cookies.setAll([{name:'auth-session',value:'synthetic',options:{path:'/',maxAge:999999}}]);return {data:{user:{id:userId}}};}}})}};
 const module={exports:{}};const code=ts.transpileModule(fs.readFileSync(new URL('src/lib/maeil-teacher-login.ts',root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports','process',code)(name=>overrides[name]||require(name),module,module.exports,{env:{SUPABASE_SERVICE_ROLE_KEY:'synthetic-key',NEXT_PUBLIC_SUPABASE_URL:'https://example.test',NEXT_PUBLIC_SUPABASE_ANON_KEY:'synthetic-anon'}});
 const api=module.exports;
 for(const app of ['speaking','voca'])for(managementView of [true,false]){
  const target=app==='speaking'?'/teacher':'/admin/classes';
  const start=api.startTeacherLogin({nextUrl:new URL('https://app.example.test/api/start?target='+encodeURIComponent(target))},app);
  assert.equal(start.status,307);const url=new URL(start.data.url),tx=start.cookies.get('maeil_teacher_transaction');
  globalThis.fetch=async(url,options)=>{const input=JSON.parse(options.body);if(String(url).endsWith('/exchange'))return Response.json({audience:app,target,proof:'verified-launch',navigation:{workspace:'teaching',programs:['voca'],canReturnToManagement:managementView}});assert.equal(input.proof,'verified-launch');assert.equal(input.purpose,'launch');return Response.json(staff());};
  const callback=new URL('https://app.example.test/api/callback?state='+url.searchParams.get('state')+'&code=synthetic');
  const result=await api.finishTeacherLogin({nextUrl:callback,url:callback.href,cookies:{get:()=>tx,getAll:()=>[]}},app);
  assert.equal(result.status,307);assert.equal(new URL(result.data.url).pathname,target);
  const nav=JSON.parse(result.cookies.get('maeil_teacher_nav').value);assert.equal(nav.isAdmin,false);assert.equal(nav.supervisor,false);assert.equal(nav.canReturnToManagement,managementView);
  if(managementView){assert.ok(result.cookies.get('auth-session').maxAge<=1700);assert.equal(nav.teacherName,'가상 선생님');}else assert.equal(result.cookies.get('auth-session').maxAge,999999);
  allow=false;const blocked=await api.finishTeacherLogin({nextUrl:callback,url:callback.href,cookies:{get:()=>tx,getAll:()=>[]}},app);assert.equal(blocked.status,403);assert.equal(blocked.cookies.get('auth-session'),undefined);allow=true;
 }
});
