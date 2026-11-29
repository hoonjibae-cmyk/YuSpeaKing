import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);

const {NextRequest}=require('next/server');let fail=false,testIdentity=false,reads=[],rpcCalls=[],rpcError=null;const original=Module._load;
Module._load=function(name,parent,main){
 if(name==='@/lib/coupon-redemption')return require(path.join(repo,'src/lib/coupon-redemption.ts'));
 if(name==='@/lib/learning-portal-report')return {verifyPortalIdentity:async token=>{if(token!=='Bearer fixture')throw Error('AUTH');return {cardId:'123',userId:'own',isTest:testIdentity};}};
 if(name==='@/lib/supabase/admin')return {createAdminClient:()=>({async rpc(name,input){rpcCalls.push({name,input});return {error:rpcError?{message:rpcError}:null,data:{requestId:input.p_request,redeemed:input.p_expected_goal,remaining:input.p_expected_count-input.p_expected_goal,redeemedAt:'2026-11-29T08:00:00.123456+00:00'}};},from(table){const filters=[];reads.push({table,filters});const q={select(){return q;},eq(k,v){filters.push([k,v]);return q;},gte(k,v){filters.push([k,v]);return q;},gt(k,v){filters.push([k,v]);return q;},order(){return q;},limit(){return q;},single(){return q;},maybeSingle(){return q;},then(fn){return Promise.resolve({error:fail?{}:null,count:7,data:table==='special_coupon_events'?[{id:'fixture',amount:1,reason:'성실한 학습',created_at:'2026-11-26'}]:table==='students'?{id:'own-student',class_id:'own-class',status:'approved',hr_student_id:testIdentity?null:'123',coupons_reset_at:'2026-11-01',bonus_coupons:2,carried_coupons:3}:table==='classes'?{teacher_id:'own-teacher'}:{coupon_goal:25,coupon_reward_text:'가상 보상'}}).then(fn);}};return q;}})};
 return original.call(this,name,parent,main);
};const {GET,POST}=require(path.join(repo,'src/app/api/learning-portal/student-coupons/route.ts'));Module._load=original;
test('coupon source requires own verified identity and counts only eligible submissions after reset without writes',async()=>{
 const req=()=>new NextRequest('https://yuspeaking.yussam.com/api/learning-portal/student-coupons?student_id=foreign',{headers:{Authorization:'Bearer fixture'}});
 const r=await GET(req()),c=await r.json();assert.equal(c.count,12);assert.equal(c.goal,25);assert.deepEqual(reads[0].filters,[['hr_student_id','123']]);assert.equal(c.history[0].reason,'성실한 학습');assert.deepEqual(reads.find(r=>r.table==='submissions').filters,[['student_id','own-student'],['status','evaluated'],['completeness',90],['created_at','2026-11-01']]);assert.equal((await GET(new NextRequest('https://yuspeaking.yussam.com/api/learning-portal/student-coupons'))).status,503);fail=true;assert.equal((await GET(req())).status,404);fail=false;testIdentity=true;const old=process.env.PORTAL_TEST_SPEAKING_STUDENT;delete process.env.PORTAL_TEST_SPEAKING_STUDENT;assert.equal((await GET(req())).status,503);if(old!==undefined)process.env.PORTAL_TEST_SPEAKING_STUDENT=old;testIdentity=false;
});
test('redemption resolves only the authenticated student, preserves request ID and reset precision',async()=>{
 const input={requestId:'59d91fd7-9dc6-43e0-a4a8-08476ded3c42',expectedCount:27,expectedGoal:25,resetAt:'2026-11-01T00:00:00.123456+00:00',studentId:'someone-else'};
 const req=(body=input,token='Bearer fixture')=>new NextRequest('https://yuspeaking.yussam.com/api/learning-portal/student-coupons?student_id=foreign',{method:'POST',headers:{Authorization:token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 reads=[];rpcCalls=[];
 const response=await POST(req());assert.equal(response.status,200);assert.equal((await response.json()).remaining,2);
 assert.deepEqual(reads[0].filters,[['hr_student_id','123']]);
 assert.deepEqual(rpcCalls[0],{name:'redeem_student_coupons',input:{p_student:'own-student',p_request:input.requestId,p_expected_count:27,p_expected_goal:25,p_expected_reset_at:input.resetAt}});
 await POST(req());assert.deepEqual(rpcCalls[1],rpcCalls[0]);
 assert.equal((await POST(req(input,'wrong'))).status,503);assert.equal(rpcCalls.length,2);
 for(const change of [{requestId:'invalid'},{expectedCount:-1},{expectedGoal:0},{expectedGoal:101},{resetAt:'yesterday'}]){
  assert.equal((await POST(req({...input,...change}))).status,400);
 }
 assert.equal(rpcCalls.length,2);
 for(const [message,status] of [['COUPON_STATE_CHANGED',409],['INSUFFICIENT_COUPONS',409],['STUDENT_NOT_FOUND',404],['database detail should stay private',503]]){
  rpcError=message;const r=await POST(req());assert.equal(r.status,status);assert.equal(JSON.stringify(await r.json()).includes(message),false);
 }rpcError=null;
 fail=true;assert.equal((await POST(req())).status,404);fail=false;
});
