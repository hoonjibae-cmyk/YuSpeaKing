import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { learningTeacherClass, learningTeacherIdentity, validId, accessError } from "@/lib/learning-teacher-access";
import { staffSample, maxPracticeBytes, type PracticeScore } from "@/lib/staff-sample";
import { assessSpeech } from "@/lib/ai/assess-speech";

export const maxDuration = 300;
const headers = {"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"};
// Short, instance-local throttle. It holds only a digest and request counters.
const limits = new Map<string,{until:number;count:number}>();
function checkBudget(email:string) {
  const key = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  const now = Date.now();
  limits.forEach((window,id)=>{ if (window.until<=now) limits.delete(id); });
  const window = limits.get(key)??{until:now+60_000,count:0};
  if (++window.count>5) throw accessError("잠시 후 다시 채점해 주세요.",429);
  limits.set(key,window);
}

export async function POST(request:Request) {
  let wav:Buffer|undefined;
  try {
    const proof = request.headers.get("x-learning-proof");
    if (!proof) throw accessError("교직원 로그인을 확인해 주세요.",401);
    if (request.headers.get("content-type")!=="audio/wav" || Number(request.headers.get("content-length"))>maxPracticeBytes)
      throw accessError("2분 이내로 녹음해 주세요.",413);
    const params = new URL(request.url).searchParams;
    let reference = staffSample.passage_text;
    if (params.has("classId") || params.has("assignmentId")) {
      const id = params.get("assignmentId");
      if (!validId(id)) throw accessError("과제를 확인해 주세요.");
      const {db,klass,staffEmail} = await learningTeacherClass(proof,params.get("classId"));
      checkBudget(staffEmail);
      const row = await db.from("assignments").select("passage_text").eq("class_id",klass.id).eq("id",id).maybeSingle();
      if (row.error || !row.data?.passage_text) throw accessError("이 반의 과제를 확인해 주세요.",403);
      reference = row.data.passage_text;
    } else {
      checkBudget((await learningTeacherIdentity(proof)).email);
    }
    wav = Buffer.from(await request.arrayBuffer());
    // Accept only the exact PCM container produced by wav-client. No metadata or arbitrary text.
    if (wav.length<16044 || wav.length>maxPracticeBytes || wav.length%2 ||
        wav.toString("ascii",0,4)!=="RIFF" || wav.readUInt32LE(4)!==wav.length-8 ||
        wav.toString("ascii",8,16)!=="WAVEfmt " || wav.readUInt32LE(16)!==16 ||
        wav.readUInt16LE(20)!==1 || wav.readUInt16LE(22)!==1 || wav.readUInt32LE(24)!==16000 ||
        wav.readUInt32LE(28)!==32000 || wav.readUInt16LE(32)!==2 || wav.readUInt16LE(34)!==16 ||
        wav.toString("ascii",36,40)!=="data" || wav.readUInt32LE(40)!==wav.length-44)
      throw accessError("녹음 형식이나 길이를 확인해 주세요. 최대 2분까지 가능해요.");
    const {scores,alignmentOnly} = await assessSpeech(wav,reference,true);
    const {accuracy,fluency,completeness,pronunciation,prosody,truncated,words} = scores;
    const result:PracticeScore = {accuracy,fluency,completeness,pronunciation,prosody,truncated,words,alignmentOnly};
    return NextResponse.json(result,{headers});
  } catch (error) {
    const e = error as Error & {status?:number};
    return NextResponse.json({error:e.status?e.message:"발음 채점을 완료하지 못했어요. 녹음 상태를 확인하고 다시 시도해 주세요."},{status:e.status||503,headers});
  } finally {
    wav?.fill(0);
  }
}
