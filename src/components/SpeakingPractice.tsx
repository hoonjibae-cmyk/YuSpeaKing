import Recorder from "@/app/student/assignments/[assignmentId]/Recorder";
import {isWaveNetVoice} from "@/lib/sample-voices";

export type SpeakingMaterial = {
  id:string; title:string; passage_text:string; sample_voice:string|null;
  sample_audio_url:string|null; sample_audio_slow_url:string|null;
};

export function SpeakingPractice({assignment,alreadySubmitted,remainingAttempts,isPast,onPracticeComplete,practiceAudio}:{
  assignment:SpeakingMaterial; alreadySubmitted:boolean; remainingAttempts:number; isPast:boolean;
  onPracticeComplete?:(wav:Blob)=>Promise<void>;
  practiceAudio?:string;
}){
  const MAX_ATTEMPTS=1;
  return <>
      <h1 className="mt-3 text-xl font-bold">{assignment.title}</h1>

      {/* 1. 원어민 샘플 듣기 (천천히 / 원어민 속도) */}
      <section className="mt-6">
        <h2 className="text-sm font-semibold text-slate-500">
          1. 원어민 발음 듣기 🎧
        </h2>
        {assignment.sample_audio_url ? (
          <div className="mt-2 space-y-3">
            {assignment.sample_audio_slow_url && (
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="mb-1 text-xs font-medium text-brand">
                  {isWaveNetVoice(assignment.sample_voice ?? "")
                    ? "🐢 천천히 듣기 (자연스러운 0.7배속)"
                    : "🐢 또박또박 듣기 (단어 하나하나 발음에 집중해요)"}
                </div>
                <audio
                  src={assignment.sample_audio_slow_url}
                  controls
                  className="w-full"
                />
              </div>
            )}
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-1 text-xs font-medium text-slate-500">
                🎧 원어민 속도 (익숙해지면 이걸로!)
              </div>
              <audio
                src={assignment.sample_audio_url}
                controls
                className="w-full"
              />
            </div>
          </div>
        ) : (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
            샘플 음성을 준비 중이에요.
          </p>
        )}
      </section>

      {/* 2. 지문 */}
      <section className="mt-6">
        <h2 className="text-sm font-semibold text-slate-500">2. 지문 읽기 📖</h2>
        <div className="mt-2 whitespace-pre-wrap rounded-2xl border border-slate-200 bg-white p-5 text-lg leading-relaxed">
          {assignment.passage_text}
        </div>
      </section>

      {/* 3. 녹음 & 제출 */}
      <section className="mt-6">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-500">
            3. 직접 읽으며 녹음하기 🎙️
          </h2>
          {!isPast && !onPracticeComplete && (
            <span
              className={`text-xs font-medium ${
                remainingAttempts <= 0 ? "text-red-500" : "text-slate-500"
              }`}
            >
              남은 제출 {remainingAttempts}/{MAX_ATTEMPTS}회
            </span>
          )}
        </div>
        <div className="mt-2">
          {isPast ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center">
              <div className="text-2xl">🔒</div>
              <p className="mt-2 text-sm font-medium text-slate-600">
                마감된 과제예요. 지금은 새로 제출할 수 없어요.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                지문과 원어민 음성은 계속 듣고 연습할 수 있어요.
              </p>
            </div>
          ) : (
            <Recorder
              assignmentId={assignment.id}
              preview={!!onPracticeComplete}
              onPracticeScoreAction={onPracticeComplete}
              practiceAudio={practiceAudio}
              alreadySubmitted={alreadySubmitted}
              remainingAttempts={remainingAttempts}
              passageWords={
                assignment.passage_text.trim().split(/\s+/).filter(Boolean)
                  .length
              }
            />
          )}
        </div>
      </section>
  </>;
}
