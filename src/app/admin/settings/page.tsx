import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { AI_MODELS, DEFAULT_AI_MODEL, isKnownModel } from "@/lib/settings";
import { alimtalkConfigured } from "@/lib/solapi";
import { listSlackMembers } from "@/lib/slack";
import {
  saveAiModel,
  saveWeeklyReportEmails,
  sendWeeklyReportNow,
} from "../actions";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { getWeeklyReportEmails } from "@/lib/settings";
import SubmitButton from "@/components/SubmitButton";
import { CrownMark } from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: { saved?: string; error?: string };
}) {
  await requireAdmin();

  const { data } = await createAdminClient()
    .from("app_settings")
    .select("ai_model, updated_at")
    .eq("id", 1)
    .maybeSingle();

  const saved = (data as { ai_model?: string | null } | null)?.ai_model ?? null;
  const envModel = process.env.ANTHROPIC_MODEL || null;
  // 실제로 쓰이는 값 (settings.getAiModel 과 같은 우선순위)
  const effective =
    saved && isKnownModel(saved) ? saved : envModel || DEFAULT_AI_MODEL;

  const weeklyEmails = await getWeeklyReportEmails();
  // 슬랙에서 멤버를 읽어 와 고르게 한다. 못 읽으면 직접 적는 칸으로 돌아간다.
  const slackMembers = await listSlackMembers();
  // 목록에 없는데 이미 받는 사람으로 들어 있는 주소 (외부 게스트 등)
  const extraEmails = weeklyEmails.filter(
    (e) => !(slackMembers ?? []).some((m) => m.email === e),
  );
  const talkReady = alimtalkConfigured();
  const envRows: [string, boolean][] = [
    ["SOLAPI_API_KEY", !!process.env.SOLAPI_API_KEY],
    ["SOLAPI_API_SECRET", !!process.env.SOLAPI_API_SECRET],
    ["SOLAPI_PFID (발신프로필)", !!process.env.SOLAPI_PFID],
    [
      "SOLAPI_TEMPLATE_ID (월말 리포트 템플릿)",
      !!process.env.SOLAPI_TEMPLATE_ID,
    ],
    [
      "SOLAPI_INVITE_TEMPLATE_ID (가입 안내 템플릿)",
      !!process.env.SOLAPI_INVITE_TEMPLATE_ID,
    ],
    [
      "SOLAPI_PARENT_TEMPLATE_ID (학부모 링크 템플릿)",
      !!process.env.SOLAPI_PARENT_TEMPLATE_ID,
    ],
    ["SOLAPI_SENDER (발신번호·문자 대체용)", !!process.env.SOLAPI_SENDER],
  ];

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <Link href="/admin" className="text-sm text-slate-500 hover:underline">
        ← 운영자
      </Link>
      <header className="mt-3 flex items-center gap-3">
        <CrownMark className="h-9 w-9" />
        <div>
          <h1 className="text-2xl font-bold text-brand">설정</h1>
          <p className="text-sm text-slate-500">AI 모델 · 알림톡 연동 상태</p>
        </div>
      </header>

      {searchParams.saved && (
        <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
          ✅{" "}
          {searchParams.saved.startsWith("sent:")
            ? `주간 요약을 ${searchParams.saved.slice(5).replace(/^(\d+)/, "$1명에게")} 보냈어요.`
            : searchParams.saved === "weekly"
              ? "받는 사람을 저장했어요. 다음 월요일 낮 12시부터 적용됩니다."
              : "저장했어요. 새로 생성되는 채점·피드백·리포트부터 적용됩니다."}
        </p>
      )}
      {searchParams.error && (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {decodeURIComponent(searchParams.error)}
        </p>
      )}

      {/* AI 모델 */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">AI 모델</h2>
        <p className="mt-1 text-xs text-slate-500">
          학생 피드백·월말 리포트·문장 선별·사진 지문 읽기에 함께 쓰입니다. 발음
          채점은 Azure가 맡으므로 이 설정과 무관해요.
        </p>

        <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
          지금 쓰는 모델 <b className="text-brand">{effective}</b>
          <span className="ml-2 text-xs text-slate-400">
            {saved && isKnownModel(saved)
              ? "(이 화면에서 지정)"
              : envModel
                ? "(환경변수 ANTHROPIC_MODEL)"
                : "(기본값)"}
          </span>
        </div>

        <form action={saveAiModel} className="mt-4 space-y-2">
          {AI_MODELS.map((m) => (
            <label
              key={m.id}
              className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 hover:border-brand"
            >
              <input
                type="radio"
                name="model"
                value={m.id}
                defaultChecked={m.id === effective}
                className="mt-1"
              />
              <span className="min-w-0">
                <span className="font-medium">{m.label}</span>
                <span className="ml-2 font-mono text-[11px] text-slate-400">
                  {m.id}
                </span>
                <span className="block text-xs text-slate-500">{m.note}</span>
              </span>
            </label>
          ))}
          <SubmitButton
            pendingText="저장 중…"
            className="mt-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
          >
            모델 저장
          </SubmitButton>
        </form>
      </section>

      {/* 주간 운영 요약 */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">매일러닝 주간 통합 리포트 (슬랙)</h2>
        <p className="mt-1 text-xs text-slate-500">
          매주 <b>월요일 낮 12시</b>에 지난주(월~일) 요약을 슬랙 DM 으로
          보냅니다. 유스피킹·하루보카·하루리뷰의 반별 완료 인원·평균 점수와 완료 기록이 없는 학생 명단이 들어갑니다.
          계정이 발급된 활성 학생이 있는 담당 강사는 본인 반 리포트를 자동으로 받습니다.
          아래 지정 수신자는 전체 반 리포트를 받으며, 담당 강사와 겹치면 한 번만 보냅니다.
        </p>

        <form action={saveWeeklyReportEmails} className="mt-3">
          {slackMembers ? (
            <>
              <label className="text-xs font-medium text-slate-500">
                전체 반 리포트 수신자 (슬랙 워크스페이스 멤버 {slackMembers.length}
                명)
              </label>
              <div className="mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-300">
                {slackMembers.map((m) => (
                  <label
                    key={m.id}
                    className="flex cursor-pointer items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      name="picked"
                      value={m.email}
                      defaultChecked={weeklyEmails.includes(m.email)}
                      className="h-4 w-4 shrink-0"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {m.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {m.email}
                    </span>
                  </label>
                ))}
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-brand">
                  목록에 없는 사람 직접 적기
                </summary>
                <textarea
                  name="emails"
                  rows={2}
                  defaultValue={extraEmails.join("\n")}
                  placeholder="guest@example.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-brand focus:outline-none"
                />
              </details>
            </>
          ) : (
            <>
              <label className="text-xs font-medium text-slate-500">
                받는 사람의 슬랙 이메일 (한 줄에 하나)
              </label>
              <p className="mt-0.5 text-[11px] text-amber-600">
                ⚠️ 슬랙 멤버 목록을 읽지 못해 직접 적는 칸으로 보여 드려요.
                (SLACK_BOT_TOKEN 과 users:read 권한을 확인해 주세요)
              </p>
              <textarea
                name="emails"
                rows={3}
                defaultValue={weeklyEmails.join("\n")}
                placeholder={"finance@example.com\nhead@example.com"}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-brand focus:outline-none"
              />
            </>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <SubmitButton
              pendingText="저장 중…"
              className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
            >
              받는 사람 저장
            </SubmitButton>
            <span className="text-xs text-slate-400">
              {weeklyEmails.length
                ? `전체 반 리포트 ${weeklyEmails.length}명 · 담당 강사는 자동 포함`
                : "전체 반 수신자 없음 · 담당 강사별 발송은 유지됩니다"}
            </span>
          </div>
        </form>

        <div className="mt-3 border-t border-slate-100 pt-3">
          <a
            href="/api/admin/weekly-image?w=1"
            target="_blank"
            rel="noreferrer"
            className="inline-block rounded-lg border border-brand bg-brand-light px-3 py-1.5 text-sm font-medium text-brand hover:bg-blue-100"
          >
            🖼️ 지난주 그림 미리보기
          </a>
          <p className="mt-1 text-[11px] text-slate-400">
            실제로 보내는 그림을 새 창에서 그대로 보여 줍니다. 발송되지 않아요.
          </p>
        </div>

        {weeklyEmails.length > 0 && (
          <form
            action={sendWeeklyReportNow}
            className="mt-3 border-t border-slate-100 pt-3"
          >
            <ConfirmSubmitButton
              message={
                "지난주 통합 리포트를 지정 수신자에게 보낼까요?\n\n담당 강사 전체에게 즉시 보내지는 않습니다. 같은 주에 이미 발송된 수신자는 제외합니다."
              }
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
            >
              📤 지금 한 번 보내 보기
            </ConfirmSubmitButton>
            <p className="mt-1 text-[11px] text-slate-400">
              월요일까지 기다리지 않고 내용을 확인할 때 쓰세요. 실제로
              발송됩니다.
            </p>
          </form>
        )}

        <p className="mt-3 text-[11px] text-slate-400">
          · 표는 <b>그림 한 장</b>으로 갑니다. 슬랙 앱에{" "}
          <span className="font-mono">files:write</span> ·{" "}
          <span className="font-mono">im:write</span> 권한이 있어야 하고, 없으면
          예전처럼 <b>글로 대신</b> 나갑니다 (안 보내지는 않아요).
          <br />· 슬랙 DM 은 <span className="font-mono">
            SLACK_BOT_TOKEN
          </span>{" "}
          으로 보냅니다. 이메일로 슬랙 계정을 찾지 못하면 공용 채널로 대신
          갑니다.
          <br />· 평균 녹음 시간은 이 기능을 켠 뒤 들어온 제출물부터 집계돼요.
        </p>
      </section>

      {/* 알림톡 */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">카카오 알림톡 (솔라피)</h2>
        <p className="mt-1 text-xs text-slate-500">
          월말 리포트를 학부모께 알림톡으로 보낼 때 씁니다. 값은 보안상 화면에서
          입력하지 않고 <b>Vercel 환경변수</b>로만 설정합니다.
        </p>

        <div
          className={`mt-3 rounded-lg px-3 py-2 text-sm ${
            talkReady
              ? "bg-green-50 text-green-700"
              : "bg-amber-50 text-amber-700"
          }`}
        >
          {talkReady
            ? "✅ 발송 준비 완료"
            : "⚠️ 아직 발송할 수 없어요. 아래 빠진 값을 채워 주세요."}
        </div>

        <ul className="mt-3 space-y-1.5">
          {envRows.map(([k, ok]) => (
            <li
              key={k}
              className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs"
            >
              <span className="font-mono text-slate-600">{k}</span>
              <span className={ok ? "text-green-600" : "text-slate-400"}>
                {ok ? "설정됨" : "비어 있음"}
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-3 text-[11px] text-slate-400">
          알림톡은 카카오 심사를 통과한 템플릿으로만 보낼 수 있어요. 템플릿
          문안은 저장소의 <code>docs/alimtalk-template.md</code> 에 정리해
          두었습니다.
        </p>
      </section>
    </main>
  );
}
