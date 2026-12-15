import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const compile=(file,modules={})=>{
 const source=fs.readFileSync(new URL("../src/"+file+".ts",import.meta.url),"utf8");
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 new Function("require","exports",js)(id=>{assert.ok(id in modules,id);return modules[id]},exports);
 return exports;
};
test("staff only assessment validates the waveform, never calls a submission and drops raw audio and transcript",async()=>{
 const sample=compile("lib/staff-sample");
 assert.equal(sample.staffSample.passage_text.split("\n").length,10);
 let calls=0,received;
 const accessError=(message,status=400)=>Object.assign(Error(message),{status});
 const {POST}=compile("app/api/learning-portal/practice-score/route",{
  "next/server":{NextResponse:Response},"node:crypto":await import("node:crypto"),
  "@/lib/learning-teacher-access":{accessError,validId:id=>id==="valid",
   learningTeacherIdentity:async proof=>{assert.equal(proof,"staff");return {email:"teacher@example.invalid"}},
   learningTeacherClass:async()=>{throw accessError("not allowed",403)}},
  "@/lib/staff-sample":sample,
  "@/lib/ai/assess-speech":{assessSpeech:async(wav,text,transient)=>{
   calls++;received=wav;assert.equal(text,sample.staffSample.passage_text);assert.equal(transient,true);
   return {scores:{pronunciation:91,recognizedText:"private"},alignmentOnly:false};
  }}
 });
 const pcm=Buffer.alloc(32044);
 pcm.write("RIFF");pcm.write("WAVEfmt ",8);pcm.write("data",36);
 for(const [n,v] of [[4,32036],[16,16],[24,16000],[28,32000],[40,32000]])pcm.writeUInt32LE(v,n);
 for(const [n,v] of [[20,1],[22,1],[32,2],[34,16]])pcm.writeUInt16LE(v,n);
 const send=(body,scope="",proof="staff")=>POST(new Request("https://example.invalid/score"+scope,{method:"POST",body,headers:{"x-learning-proof":proof,"content-type":"audio/wav"}}));
 assert.equal((await send(pcm,"","")).status,401);
 assert.equal((await send(pcm,"?classId=a&assignmentId=valid")).status,403);
 assert.equal((await send(Buffer.alloc(32044))).status,400);
 assert.equal(calls,0);
 const res=await send(pcm);
 assert.deepEqual(await res.json(),{pronunciation:91,alignmentOnly:false});
 assert.match(res.headers.get("cache-control"),/no-store/);
 assert.ok(received.every(x=>x===0));assert.equal(calls,1);
});
