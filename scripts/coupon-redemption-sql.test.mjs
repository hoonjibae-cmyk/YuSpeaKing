import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const migration=await readFile(new URL('../supabase/migrations/20261129071548_maeil_coupon_redemptions.sql',import.meta.url),'utf8');
const db=new PGlite();
await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create table public.teachers(id uuid primary key,coupon_goal integer);
 create table public.classes(id uuid primary key,teacher_id uuid references teachers);
 create table public.students(id uuid primary key,class_id uuid references classes,status text,
   coupons_reset_at timestamptz,bonus_coupons integer,carried_coupons integer);
 create table public.submissions(id uuid primary key,student_id uuid references students,
   status text,completeness numeric,created_at timestamptz);
 grant usage on schema public to service_role;
 grant select,update on students to service_role;
 grant select,update on teachers to service_role;
 grant select on classes,submissions to service_role;
`);
await db.exec(migration);
const teacher=randomUUID(),klass=randomUUID();
await db.query('insert into teachers values ($1,25)',[teacher]);
await db.query('insert into classes values ($1,$2)',[klass,teacher]);
async function student({bonus=0,carried=0,auto=0,status='approved',reset=null}={}){
 const id=randomUUID();await db.query('insert into students values ($1,$2,$3,$4,$5,$6)',[id,klass,status,reset,bonus,carried]);
 for(let i=0;i<auto;i++)await db.query("insert into submissions values ($1,$2,'evaluated',90,now()-interval '1 day')",[randomUUID(),id]);
 return id;
}
async function redeem(id,count,{request=randomUUID(),goal=25,reset=null}={}){
 const result=await db.query('select public.redeem_student_coupons($1,$2,$3,$4,$5) as receipt',[id,request,count,goal,reset]);return result.rows[0].receipt;
}
const balance=async id=>(await db.query('select bonus_coupons,carried_coupons,coupons_reset_at from students where id=$1',[id])).rows[0];

test('25 eligible coupons redeem exactly once and 27 carry 2 forward',async()=>{
 const exact=await student({auto:23,bonus:2});const receipt=await redeem(exact,25);assert.equal(receipt.remaining,0);assert.equal(receipt.redeemed,25);
 const extra=await student({auto:20,bonus:3,carried:4});const r=await redeem(extra,27);assert.equal(r.remaining,2);
 const s=await balance(extra);assert.equal(s.carried_coupons,2);assert.equal(s.bonus_coupons,0);assert.ok(s.coupons_reset_at);
});
test('below goal, disabled students and changed snapshots never change a balance',async()=>{
 const id=await student({bonus:24});await assert.rejects(redeem(id,24),/INSUFFICIENT_COUPONS/);assert.equal((await balance(id)).bonus_coupons,24);
 const disabled=await student({bonus:30,status:'inactive'});await assert.rejects(redeem(disabled,30),/STUDENT_NOT_FOUND/);
 await assert.rejects(redeem(id,25),/COUPON_STATE_CHANGED/);
 await assert.rejects(redeem(id,24,{goal:20}),/COUPON_STATE_CHANGED/);
 await assert.rejects(redeem(id,24,{reset:'2026-11-01T00:00:00Z'}),/COUPON_STATE_CHANGED/);
 await assert.rejects(redeem(randomUUID(),25),/STUDENT_NOT_FOUND/);
 assert.equal((await db.query('select count(*)::int as n from coupon_redemptions where student_id=$1',[id])).rows[0].n,0);
});
test('retry returns the same receipt; distinct simultaneous requests cannot redeem twice',async()=>{
 const id=await student({bonus:60}),request=randomUUID();
 const [a,b]=await Promise.all([redeem(id,60,{request}),redeem(id,60,{request})]);assert.deepEqual(a,b);assert.equal((await balance(id)).carried_coupons,35);
 await assert.rejects(redeem(id,60),/COUPON_STATE_CHANGED/);
 await assert.rejects(redeem(id,35,{request}),/REQUEST_CONFLICT/);
 // Preserve database microseconds when sending the snapshot, just as the API does.
 const reset=(await db.query('select coupons_reset_at::text as value from students where id=$1',[id])).rows[0].value;
 const races=await Promise.allSettled([redeem(id,35,{reset}),redeem(id,35,{reset})]);
 assert.equal(races.filter(x=>x.status==='fulfilled').length,1);
 assert.match(races.find(x=>x.status==='rejected').reason.message,/COUPON_STATE_CHANGED/);
 assert.equal((await balance(id)).carried_coupons,10);
});
test('automatic count excludes old, incomplete and unevaluated submissions; new ones survive redemption',async()=>{
 const id=await student({bonus:24,reset:'2026-01-01T00:00:00Z'});
 for(const [status,score,date] of [['evaluated',90,'2025-12-31'],['evaluated',89,'2026-02-01'],['submitted',100,'2026-02-01'],['evaluated',90,'2026-02-01']]){
  await db.query('insert into submissions values ($1,$2,$3,$4,$5)',[randomUUID(),id,status,score,date]);
 }
 assert.equal((await redeem(id,25,{reset:'2026-01-01T00:00:00Z'})).remaining,0);
 await db.query("insert into submissions values ($1,$2,'evaluated',95,now()+interval '1 second')",[randomUUID(),id]);
 const count=(await db.query('select count(*)::int as n from submissions sub join students s on s.id=sub.student_id where s.id=$1 and sub.created_at>s.coupons_reset_at and sub.status=\'evaluated\' and sub.completeness>=90',[id])).rows[0].n;
 assert.equal(count,1);
});
test('function and receipt table are server-only; own receipt IDs cannot expose another student',async()=>{
 const permissions=(await db.query(`select
  has_function_privilege('anon','public.redeem_student_coupons(uuid,uuid,integer,integer,timestamptz)','execute') as anon,
  has_function_privilege('authenticated','public.redeem_student_coupons(uuid,uuid,integer,integer,timestamptz)','execute') as logged_in,
  has_function_privilege('service_role','public.redeem_student_coupons(uuid,uuid,integer,integer,timestamptz)','execute') as server,
  has_table_privilege('authenticated','public.coupon_redemptions','select') as receipt,
  (select relrowsecurity from pg_class where oid='public.coupon_redemptions'::regclass) as rls`)).rows[0];
 assert.deepEqual(permissions,{anon:false,logged_in:false,server:true,receipt:false,rls:true});
 const a=await student({bonus:25}),b=await student({bonus:2}),request=randomUUID();await redeem(a,25,{request});
 await assert.rejects(redeem(b,25,{request}),/COUPON_STATE_CHANGED/);assert.equal((await balance(b)).bonus_coupons,2);
 const serverStudent=await student({bonus:25});await db.exec('set role service_role');
 try{assert.equal((await redeem(serverStudent,25)).remaining,0);}finally{await db.exec('reset role');}
});
test.after(()=>db.close());
