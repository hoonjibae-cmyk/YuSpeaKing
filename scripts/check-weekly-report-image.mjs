// Manual release check with synthetic data only. No messages or files are shared.
import fs from 'node:fs';
import path from 'node:path';
import Module, {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createHmac,randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url),ts=require('typescript');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f);
const original=Module._load;
Module._load=function(name,parent,main){if(name==='server-only')return{};return original.call(this,name,parent,main);};
const {renderWeeklyImage}=require(path.join(root,'src/lib/weekly-image.tsx'));
Module._load=original;
try{
 const png=Buffer.from(await renderWeeklyImage({range:'2026.11.23 ~ 2026.11.29',noDurationYet:false,classes:[{classId:'fixture',className:'검증용 가상 반',teacherName:'가상 교사',students:10,created:3,submitted:8,rate:80,avgScore:86,avgSeconds:75,missing:['가상 학생 A','가상 학생 B']}]}));
 if(!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||png.readUInt32BE(16)!==1000||png.length>2_500_000)throw Error('WEEKLY_IMAGE_INVALID');
 console.log('[weekly-image-check]',JSON.stringify({format:'png',width:png.readUInt32BE(16),height:png.readUInt32BE(20),bytes:png.length,synthetic:true}));
 if(process.argv.includes('--relay')){
  const key=process.env.MAEIL_SLACK_RELAY_SECRET;if(!key)throw Error('RELAY_NOT_CONFIGURED');
  const body=JSON.stringify({id:randomUUID(),at:Date.now(),userId:'UDRYRUN',text:'Synthetic release check',dryRun:true,image:{filename:'verification.png',title:'검증용 가상 리포트',comment:'발송하지 않는 연결 검사',pngBase64:png.toString('base64')}});
  const signature=createHmac('sha256',key).update('speaking-staff-notice:'+body).digest('hex');
  const response=await fetch('https://voca.yussam.com/api/internal/speaking-staff-notice',{method:'POST',headers:{'content-type':'application/json','x-maeil-signature':signature},body,redirect:'error',signal:AbortSignal.timeout(30000)});
  const data=await response.json();
  if(!response.ok||data.ok!==true||data.botReady!==true||data.fileUploadReady!==true||data.delivered!==false)throw Error('RELAY_IMAGE_CHECK_FAILED');
  console.log('[weekly-image-relay-check]',JSON.stringify({botReady:true,fileUploadReady:true,delivered:false}));
 }
}catch(error){console.error('[weekly-image-check]',error.code==='ERR_INVALID_URL'?'This Next.js renderer requires a Linux build environment for the standalone check.':error.message);process.exitCode=1;}
