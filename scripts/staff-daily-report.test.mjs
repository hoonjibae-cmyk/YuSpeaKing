import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript'),repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,f);
const original=Module._load;Module._load=function(name,parent,main){if(name==='server-only')return {};return original.call(this,name,parent,main);};
const {staffDailyEvidence}=require(path.join(repo,'src/lib/staff-daily-evidence.ts')),{sendMaeilNotice,sendMaeilReportImage}=require(path.join(repo,'src/lib/maeil-slack-relay.ts')),{notifyTeacherImage}=require(path.join(repo,'src/lib/slack.ts'));Module._load=original;
const {staffWeeklyEvidence}=require(path.join(repo,'src/lib/staff-weekly-evidence.ts'));
test('weekly speaking preserves duration and ignores duplicate/regraded submissions outside Monday-Sunday',()=>{
 const students=[{id:'s',hr_student_id:'card',approved_at:'2026-11-01T00:00Z'}];
 const assignments=['a','b','c','d'].map(id=>({id,title:id,created_at:'2026-11-23T00:00Z',due_date:'2026-11-28'}));
 const submission=(id,assignment_id,created_at,score=80)=>({id,assignment_id,student_id:'s',status:'evaluated',overall_score:score,audio_seconds:75,created_at,updated_at:created_at});
 const subs=[submission('a','a','2026-11-22T15:00Z'),submission('retry','a','2026-11-26T00:00Z',100),submission('b','b','2026-11-29T14:59:59Z'),submission('c','c','2026-11-29T15:00Z'),submission('old','d','2026-11-22T14:59:59Z'),submission('retryd','d','2026-11-26T00:00Z')];
 const [s]=staffWeeklyEvidence(students,assignments,subs,'2026-11-23','2026-11-30');
 assert.deepEqual(s.activity.map(a=>a.id),['a','b']);assert.equal(s.activity[0].score,80);assert.equal(s.activity[0].seconds,75);assert.equal(s.finished,3);assert.equal(s.assigned,4);
 const config=JSON.parse(fs.readFileSync(path.join(repo,'vercel.json'),'utf8'));assert.ok(!config.crons.some(c=>c.path==='/api/cron/weekly-summary'));
});
test('speaking daily records use the first submission, exclude evaluation-only changes and isolate students',()=>{
 const students=[{id:'s',hr_student_id:'1',approved_at:'2026-11-01T00:00Z'}],tasks=[{id:'a',title:'A',created_at:'2026-11-20T00:00Z',due_date:'2026-11-28'},{id:'b',title:'B',created_at:'2026-11-20T00:00Z',due_date:'2026-11-28'}];
 const subs=[{id:'x',assignment_id:'a',student_id:'s',status:'evaluated',overall_score:90,created_at:'2026-11-28T06:00Z',updated_at:'2026-11-28T06:10Z'},
 {id:'y',assignment_id:'b',student_id:'s',status:'evaluated',overall_score:80,created_at:'2026-11-27T06:00Z',updated_at:'2026-11-29T01:00Z'},
 {id:'z',assignment_id:'b',student_id:'foreign',status:'evaluated',overall_score:100,created_at:'2026-11-29T01:00Z',updated_at:'2026-11-29T01:05Z'},
 {id:'retry',assignment_id:'b',student_id:'s',status:'evaluated',overall_score:95,created_at:'2026-11-29T02:00Z',updated_at:'2026-11-29T02:05Z'}];
 const [s]=staffDailyEvidence(students,tasks,subs,'2026-11-29T06:00:00.000Z');assert.equal(s.assigned,2);assert.equal(s.finished,2);assert.deepEqual(s.activity,[{id:'a',title:'A',score:90}]);
 assert.equal(staffDailyEvidence(students,tasks,subs,'2026-11-30T06:00:00.000Z')[0].activity.length,0);
});

test('weekly PNG uses the signed relay, preserves bytes and never sends twice after an ambiguous response',async()=>{
 const old=global.fetch,key=process.env.MAEIL_SLACK_RELAY_SECRET,oldToken=process.env.SLACK_BOT_TOKEN;
 const png=Uint8Array.from([137,80,78,71,13,10,26,10]).buffer,opts={filename:'weekly.png',title:'주간 요약',comment:'Report',fallbackText:'Full report'};
 try{
  process.env.MAEIL_SLACK_RELAY_SECRET='fixture-secret';process.env.SLACK_BOT_TOKEN='fixture-directory-only';
  for(const mode of['image','safe-fallback','ambiguous','no-format']){
   const calls=[];global.fetch=async(url,options)=>{calls.push({url,options});
    if(url.startsWith('https://slack.com/api/users.lookupByEmail'))return Response.json({ok:true,user:{id:'UTEACHER'}});
    if(mode==='ambiguous')throw Error('unknown');
    return Response.json({ok:true,...(mode==='no-format'?{}:mode==='image'?{format:'image'}:{format:'text',fallbackReason:'image-upload-failed'})});
   };
   const result=await notifyTeacherImage('teacher@example.invalid',png,opts);
   assert.equal(result.ok,['image','safe-fallback'].includes(mode),mode);assert.equal(Boolean(result.fellBackTo),mode==='safe-fallback');
   assert.equal(calls.length,2);assert.equal(calls[0].options.headers.Authorization,'Bearer fixture-directory-only');
   assert.equal(calls[1].url,'https://voca.yussam.com/api/internal/speaking-staff-notice');
   const body=JSON.parse(calls[1].options.body);assert.equal(body.userId,'UTEACHER');assert.equal(body.text,'Full report');assert.deepEqual(Buffer.from(body.image.pngBase64,'base64'),Buffer.from(png));
   const {createHmac}=require('node:crypto');assert.equal(calls[1].options.headers['x-maeil-signature'],createHmac('sha256','fixture-secret').update('speaking-staff-notice:'+calls[1].options.body).digest('hex'));
  }
  const calls=[];global.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return Response.json({ok:true,format:'text'});};
  assert.ok((await sendMaeilReportImage('UTEACHER',new ArrayBuffer(2_500_001),opts)).fellBackTo);assert.equal(calls.length,1);assert.equal(calls[0].image,undefined);
 }finally{global.fetch=old;for(const[k,v]of[['MAEIL_SLACK_RELAY_SECRET',key],['SLACK_BOT_TOKEN',oldToken]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
test('all notice writes use the signed Maeil relay and fail closed without configuration',async()=>{
 const old=global.fetch,key=process.env.MAEIL_SLACK_RELAY_SECRET;let calls=[];
 try{delete process.env.MAEIL_SLACK_RELAY_SECRET;await assert.rejects(sendMaeilNotice('UTEACHER','test'),/NOT_CONFIGURED/);
 process.env.MAEIL_SLACK_RELAY_SECRET='fixture-secret';global.fetch=async(url,options)=>{calls.push({url,options});return Response.json({ok:true});};
 await sendMaeilNotice('UTEACHER','test');assert.equal(calls.length,1);assert.equal(calls[0].url,'https://voca.yussam.com/api/internal/speaking-staff-notice');assert.match(calls[0].options.headers['x-maeil-signature'],/^[a-f0-9]{64}$/);assert.equal(JSON.parse(calls[0].options.body).userId,'UTEACHER');
 global.fetch=async()=>Response.json({ok:false},{status:503});await assert.rejects(sendMaeilNotice('UTEACHER','test'),/UNCONFIRMED/);
 const source=fs.readFileSync(path.join(repo,'src/lib/slack.ts'),'utf8');assert.ok(!/chat\.postMessage|files\.completeUploadExternal|SLACK_WEBHOOK_URL/.test(source));
 assert.ok(!JSON.parse(fs.readFileSync(path.join(repo,'vercel.json'),'utf8')).crons.some(c=>c.path==='/api/cron/daily-summary'));
 }finally{global.fetch=old;if(key===undefined)delete process.env.MAEIL_SLACK_RELAY_SECRET;else process.env.MAEIL_SLACK_RELAY_SECRET=key;}
});
