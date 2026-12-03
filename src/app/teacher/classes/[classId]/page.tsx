import Link from "next/link";
import { notFound } from "next/navigation";
import { getTeacherContext } from "@/lib/teacher-context";
import {
  deleteStudent,
  approveStudent,
  rejectStudent,
  resetStudentPassword,
  archiveClass,
  unarchiveClass,
  grantCoupon,
  regenerateParentToken,
  requestClassTransfer,
  renameClass,
  setCouponHelper,
  saveParentPhone,
} from "../../actions";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { createAdminClient } from "@/lib/supabase/admin";
import SubmitButton from "@/components/SubmitButton";
import CopyButton from "@/components/CopyButton";
import ImpersonationBanner from "@/components/ImpersonationBanner";
import PassageComposer from "./PassageComposer";
import { waveNetTestEnabled } from "@/lib/sample-voices";
import AssignmentCard, { type AssignmentRow } from "./AssignmentCard";
import { todayKST, archiveCutoffKST, ARCHIVE_AFTER_DAYS } from "@/lib/date";
import { coTaughtClassIds } from "@/lib/transfers";
import { listCouponHelpers } from "@/lib/coupon-helpers";
import { sharedClassIds, accessFor } from "@/lib/class-access";
import { getSyncMode } from "@/lib/hr/sync";
import { appOrigin } from "@/lib/app-url";

export default async function ClassDetailPage({
  params,
  searchParams,
}: {
  params: { classId: string };
  searchParams: {
    error?: string;
    pwreset?: string;
    moved?: string;
    requested?: string;
    renamed?: string;
    helper?: string;
  };
}) {
  const { db, effectiveId, isImpersonating, actingName, role } =
    await getTeacherContext();
  const { classId } = params;
  // 운영자는 인수인계를 요청·수락 없이 바로 처리한다
  const isAdmin = role === "admin";

  // 마감 후 ARCHIVE_AFTER_DAYS 일이 지난 과제는 목록에서 빼고 보관함으로 보낸다.
  // 반이 1년치 과제를 쌓아도 이 화면은 진행 중인 과제만 불러온다.
  const cutoff = archiveCutoffKST();

  // 이 화면에 필요한 조회를 한꺼번에 (서로 의존하지 않는다)
  const [
    { data: klass },
    shared,
    { data: students },
    { data: assignments },
    { count: archivedAssignments },
    { data: meRow },
    { data: myClassesRaw },
    { data: otherTeachersRaw },
    helpers,
  ] = await Promise.all([
    db
      .from("classes")
      .select("id, name, class_code, archived_at, teacher_id")
      .eq("id", classId)
      .maybeSingle(),
    sharedClassIds(effectiveId),
    db
      .from("students")
      .select(
        "id, name, number, school, grade, username, status, bonus_coupons, carried_coupons, coupons_reset_at, parent_token, parent_phone, created_at",
      )
      .eq("class_id", classId)
      .order("created_at", { ascending: true }),
    db
      .from("assignments")
      .select(
        "id, title, passage_text, sample_audio_url, sample_audio_slow_url, sample_voice, due_date, max_attempts, created_at, submissions(overall_score, status)",
      )
      .eq("class_id", classId)
      .or(`due_date.is.null,due_date.gt.${cutoff}`)
      .order("created_at", { ascending: false }),
    db
      .from("assignments")
      .select("id", { count: "exact", head: true })
      .eq("class_id", classId)
      .lte("due_date", cutoff),
    db.from("teachers").select("signup_code").eq("id", effectiveId).single(),
    db
      .from("classes")
      .select("id, name")
      .eq("teacher_id", effectiveId)
      .order("name"),
    createAdminClient()
      .from("teachers")
      .select("id, name, email")
      .eq("status", "approved")
      .neq("id", effectiveId)
      .order("name"),
    listCouponHelpers(classId),
  ]);

  // 담임 · 인수인계 공동 관리 · 보조강사만 접근 가능.
  // 보조강사는 보기만 되므로, 고치는 버튼은 아래에서 canManage 로 가린다.
  const isOwner = klass ? klass.teacher_id === effectiveId : false;
  const { canView, canManage } = klass
    ? accessFor(classId, isOwner, shared)
    : { canView: false, canManage: false };
  if (!klass || !canView) notFound();
  const cardLink = await createAdminClient().from("class_links").select("class_id,hr_class_name,online_teacher_id").eq("class_id", classId).maybeSingle();
  // 인수인계 공동 관리(담임과 동등) / 보조강사(보기 전용) 를 구분한다
  const isCoTeacher = !isOwner && canManage;
  const isAssistant = !canManage;
  const isArchived = !!klass.archived_at;

  type Row = {
    id: string;
    name: string;
    number: number | null;
    school: string | null;
    grade: string | null;
    username: string | null;
    status: string | null;
    bonus_coupons: number | null;
    carried_coupons: number | null;
    coupons_reset_at: string | null;
    parent_token: string | null;
    parent_phone: string | null;
  };
  const roster = (students ?? []) as Row[];
  const pending = roster.filter((s) => s.status === "pending");
  // invited: Student Card 에서 들어왔고 아직 계정을 만들지 않은 학생
  // withdrawn: Student Card 에서 사라져 비활성으로 돌린 학생 (기록은 남아 있다)
  const approved = roster
    .filter((s) => s.status === "approved")
    .sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999));
  const invited = roster.filter((s) => s.status === "invited");
  const withdrawn = roster.filter((s) => s.status === "withdrawn");
  // 일원화 중에는 반·학생을 Student Card 에서만 받는다 (운영자는 예외)
  const cardOnly = role !== "admin" && (await getSyncMode()) === "oneway";

  // 학생별 쿠폰 개수 = 완성도 90 이상 제출(리셋 이후) + 선생님이 준 특별 쿠폰
  const couponCount = new Map<string, number>();
  if (approved.length) {
    const { data: couponSubs } = await db
      .from("submissions")
      .select("student_id, created_at")
      .in(
        "student_id",
        approved.map((s) => s.id),
      )
      .eq("status", "evaluated")
      .gte("completeness", 90);
    const resetAt = new Map(
      approved.map((s) => [
        s.id,
        s.coupons_reset_at ? new Date(s.coupons_reset_at).getTime() : 0,
      ]),
    );
    for (const r of (couponSubs ?? []) as {
      student_id: string;
      created_at: string;
    }[]) {
      if (new Date(r.created_at).getTime() > (resetAt.get(r.student_id) ?? 0)) {
        couponCount.set(r.student_id, (couponCount.get(r.student_id) ?? 0) + 1);
      }
    }
  }
  // 특별 쿠폰 + 지난 지급 때 목표를 넘겨 이월된 쿠폰
  for (const s of approved) {
    const extra =
      Math.max(0, s.bonus_coupons ?? 0) + Math.max(0, s.carried_coupons ?? 0);
    couponCount.set(s.id, (couponCount.get(s.id) ?? 0) + extra);
  }

  const signupCode = (meRow as { signup_code?: string } | null)?.signup_code;
  const myClasses = (myClassesRaw ?? []) as { id: string; name: string }[];
  const otherTeachers = (otherTeachersRaw ?? []) as {
    id: string;
    name: string | null;
    email: string;
  }[];

  const today = todayKST();

  const base = appOrigin();
  const signupUrl = signupCode
    ? `${base}/student/signup?t=${signupCode}`
    : `${base}/student/signup`;

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      {isImpersonating && actingName && (
        <ImpersonationBanner name={actingName} />
      )}
      <Link href="/teacher" className="text-sm text-slate-500 hover:underline">
        ← 반 목록
      </Link>

      <header className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="truncate text-xl font-bold sm:text-2xl">
            {klass.name}
          </h1>
          <Link
            href={`/teacher/classes/${classId}/trend`}
            className="whitespace-nowrap rounded-lg border border-brand bg-brand-light px-3 py-1.5 text-sm font-medium text-brand hover:bg-blue-100"
          >
            📈 성적 추이
          </Link>
          <Link
            href={`/teacher/classes/${classId}/monthly`}
            className="whitespace-nowrap rounded-lg border border-brand bg-brand-light px-3 py-1.5 text-sm font-medium text-brand hover:bg-blue-100"
          >
            📄 월말 리포트
          </Link>
        </div>
        {canManage &&
          (isArchived ? (
            <form action={unarchiveClass}>
              <input type="hidden" name="classId" value={classId} />
              <SubmitButton
                pendingText="복원 중…"
                className="whitespace-nowrap rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
              >
                다시 불러오기
              </SubmitButton>
            </form>
          ) : (
            <form action={archiveClass}>
              <input type="hidden" name="classId" value={classId} />
              <SubmitButton
                pendingText="보관 중…"
                className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
              >
                🗂️ 반 보관
              </SubmitButton>
            </form>
          ))}
      </header>

      {/* 반 이름 변경 (담임만) */}
      {isOwner && !cardLink.data && !cardLink.error && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-slate-400 hover:text-brand">
            ✏️ 반 이름 수정
          </summary>
          <form
            action={renameClass}
            className="mt-2 flex flex-wrap items-center gap-2"
          >
            <input type="hidden" name="classId" value={classId} />
            <input
              name="name"
              defaultValue={klass.name}
              required
              maxLength={40}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-brand focus:outline-none"
            />
            <SubmitButton
              pendingText="저장 중…"
              className="whitespace-nowrap rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
            >
              저장
            </SubmitButton>
          </form>
          <p className="mt-1 text-[11px] text-slate-400">
            이름만 바뀌고 학생·과제·제출 기록은 그대로예요.
          </p>
        </details>
      )}

      {cardLink.data && (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
          반 이름과 재원생 명단은 학생카드 기준으로 10분마다 자동 반영됩니다.
          {cardLink.data.online_teacher_id && " 온라인 주 담당 교사는 별도로 지정되어 유지됩니다."}
        </p>
      )}

      {isAssistant && (
        <p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600">
          👀 <b>보조강사</b>로 이 반을 보고 계세요. 명단·과제·점수를 확인할 수
          있고, <b>쿠폰 주기</b> 외에는 고칠 수 없어요.
        </p>
      )}

      {isCoTeacher && (
        <p className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-700">
          🤝 <b>인수인계 공동 관리 기간</b>이에요. 기존 담임 선생님과 함께 이
          반을 관리할 수 있고, 담임 변경일이 지나면 정식으로 이 반의 담임이
          됩니다.
        </p>
      )}

      {isArchived && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
          이 반은 <b>보관 중</b>이에요. 반 목록에는 보이지 않지만 데이터는
          유지됩니다. “다시 불러오기”로 복원할 수 있어요.
        </p>
      )}

      {searchParams.error && (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {decodeURIComponent(searchParams.error)}
        </p>
      )}

      {searchParams.moved && (
        <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
          ✅ {decodeURIComponent(searchParams.moved)} 학생을 이 반으로 옮겼어요.
          제출 기록·점수·쿠폰도 그대로 따라왔습니다.
        </p>
      )}
      {searchParams.helper && (
        <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
          {searchParams.helper === "removed"
            ? "✅ 보조 선생님 지정을 해제했어요."
            : "✅ 보조 선생님으로 지정했어요. (Slack 알림 발송)"}
        </p>
      )}
      {searchParams.renamed && (
        <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
          ✅ 반 이름을 <b>{decodeURIComponent(searchParams.renamed)}</b> (으)로
          바꿨어요.
        </p>
      )}
      {searchParams.requested && (
        <p className="mt-4 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-700">
          📨 인수인계를 요청했어요. 상대 선생님이 수락하면 완료됩니다.
          (Slack으로 알림이 갔어요)
        </p>
      )}

      {/* 보조 선생님 (쿠폰 발급 전용) */}
      {!isArchived && isOwner && otherTeachers.length > 0 && (
        <details className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">
            🎟️ 보조 선생님 (쿠폰 발급)
            {helpers.length ? ` · ${helpers.length}명` : ""}
          </summary>
          <p className="mt-2 text-xs text-slate-500">
            한 반을 두 분이 함께 맡을 때 사용해요. 지정된 선생님은{" "}
            <b>이 반 학생에게 쿠폰만 줄 수 있고</b>, 과제 출제·채점·학생 관리는
            담임 선생님만 할 수 있어요.
          </p>

          {helpers.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {helpers.map((h) => (
                <li
                  key={h.id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5"
                >
                  <span className="text-sm text-slate-700">
                    {h.name} 선생님
                  </span>
                  <form action={setCouponHelper}>
                    <input type="hidden" name="classId" value={classId} />
                    <input type="hidden" name="teacherId" value={h.id} />
                    <input type="hidden" name="remove" value="1" />
                    <button className="text-xs text-slate-400 hover:text-red-500">
                      해제
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}

          <form
            action={setCouponHelper}
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            <input type="hidden" name="classId" value={classId} />
            <select
              name="teacherId"
              required
              defaultValue=""
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none"
            >
              <option value="" disabled>
                선생님 선택
              </option>
              {otherTeachers
                .filter((t) => !helpers.some((h) => h.id === t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name || t.email} 선생님
                  </option>
                ))}
            </select>
            <SubmitButton
              pendingText="지정 중…"
              className="whitespace-nowrap rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
            >
              지정
            </SubmitButton>
          </form>
        </details>
      )}

      {/* 반 담임 인수인계 */}
      {!isArchived && isOwner && otherTeachers.length > 0 && (
        <details className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">
            🔀 반 담임 인수인계
          </summary>
          {isAdmin ? (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
              🏛️ <b>운영자 권한</b>이라 상대 선생님의 수락 없이{" "}
              <b>바로 옮겨집니다.</b> 담임 변경일이 오늘이면 지금, 미래면 그날
              자동으로 넘어가고, 두 선생님께 슬랙으로 알려 드려요.
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              담임이 바뀔 때 사용해요. 상대 선생님이 수락하면 이 반의
              학생·과제·기록 전체가 그대로 넘어갑니다.
            </p>
          )}
          <form action={requestClassTransfer} className="mt-3 space-y-2">
            <input type="hidden" name="classId" value={classId} />
            <input type="hidden" name="direction" value="give" />
            <div className="flex flex-wrap items-center gap-2">
              <select
                name="teacherId"
                required
                defaultValue=""
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none"
              >
                <option value="" disabled>
                  선생님 선택
                </option>
                {otherTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name || t.email} 선생님
                  </option>
                ))}
              </select>
              <span className="text-sm text-slate-500">
                에게 이 반을 넘기기
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-500">
              <label className="flex items-center gap-1">
                공동 관리 시작일 (선택)
                <input
                  type="date"
                  name="coteach_start"
                  min={today}
                  className="rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1">
                담임 변경일
                <input
                  type="date"
                  name="effective_date"
                  defaultValue={today}
                  min={today}
                  required
                  className="rounded border border-slate-300 px-2 py-1"
                />
              </label>
              {isAdmin ? (
                <ConfirmSubmitButton
                  message={
                    "상대 선생님의 수락 없이 이 반을 넘길까요?\n\n학생·과제·제출 기록·쿠폰이 모두 함께 넘어갑니다."
                  }
                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700"
                >
                  바로 넘기기
                </ConfirmSubmitButton>
              ) : (
                <SubmitButton
                  pendingText="요청 중…"
                  className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark"
                >
                  인수인계 요청
                </SubmitButton>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              공동 관리 시작일을 넣으면 그날부터{" "}
              <b>담임 변경일까지 두 선생님이 함께</b> 반을 관리하고, 담임
              변경일에 완전히 넘어갑니다. 비워 두면 담임 변경일에 바로 바뀝니다.
            </p>
          </form>
        </details>
      )}

      {searchParams.pwreset &&
        (() => {
          const [uname, temp] = decodeURIComponent(searchParams.pwreset!).split(
            "|",
          );
          return (
            <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
              🔑 비밀번호가 재설정됐어요 — 아이디 <b>{uname}</b> · 임시 비밀번호{" "}
              <b className="font-mono">{temp}</b> (학생에게 전달하고, 로그인 후
              이름 아래 <b>🔑 비밀번호 바꾸기</b>에서 바꾸도록 안내해 주세요)
            </p>
          );
        })()}

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        {/* 학생 명단 */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">학생 명단 ({approved.length})</h2>
            {canManage && approved.length > 0 && (
              <Link
                href={`/teacher/classes/${classId}/parents`}
                className="whitespace-nowrap rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
              >
                📩 학부모 링크 보내기
              </Link>
            )}
          </div>

          {/* 가입 신청 링크 — 링크에 담기는 가입 코드는 '지금 보는 선생님'의
              것이라, 보조강사에게 보여 주면 엉뚱한 반으로 가입된다 */}
          {canManage && cardOnly && (
            <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
              📇 이 반의 학생은 <b>Student Card</b> 에서 들어와요. 학생 추가·반
              이동은 Student Card 에서 하시면 다음 날 새벽에 반영됩니다.
            </p>
          )}
          {canManage && !cardOnly && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-medium text-slate-500">
                학생 가입 신청 링크 (학생들에게 공유)
              </div>
              {signupCode ? (
                <div className="mt-1 flex items-center gap-2">
                  <input
                    id="signup-url"
                    readOnly
                    value={signupUrl}
                    className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-600"
                  />
                  <CopyButton
                    targetId="signup-url"
                    className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
                  />
                </div>
              ) : (
                // 가입 코드가 없으면 링크에 선생님 정보가 담기지 않아 학생이 가입할 수 없다.
                // 깨진 링크를 나눠주는 대신 원인을 알린다.
                <p className="mt-1 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                  ⚠️ 아직 <b>가입 링크가 만들어지지 않았어요.</b> 이대로
                  공유하면 학생이 가입할 수 없습니다. 운영자에게{" "}
                  <b>가입 코드 발급</b>을 요청해 주세요.
                </p>
              )}
            </div>
          )}

          {/* 승인 대기 (정보 수정 후 승인 가능) */}
          {canManage && !cardOnly && pending.length > 0 && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div className="text-sm font-semibold text-amber-700">
                가입 신청 대기 {pending.length}건
              </div>
              <p className="mt-0.5 text-[11px] text-amber-600">
                학생이 잘못 적은 정보가 있으면 고친 뒤 승인하세요.
              </p>
              <ul className="mt-2 space-y-2">
                {pending.map((s) => (
                  <li key={s.id} className="rounded-lg bg-white p-3">
                    <div className="text-xs text-slate-400">
                      아이디 <span className="font-mono">{s.username}</span>
                    </div>
                    <form action={approveStudent} className="mt-2 space-y-2">
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="studentId" value={s.id} />
                      <div className="flex gap-2">
                        <input
                          name="name"
                          defaultValue={s.name}
                          placeholder="이름"
                          className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none"
                        />
                        <input
                          name="school"
                          defaultValue={s.school ?? ""}
                          placeholder="학교"
                          className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none"
                        />
                        <input
                          name="grade"
                          defaultValue={s.grade ?? ""}
                          placeholder="학년"
                          className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          name="targetClassId"
                          defaultValue={classId}
                          className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none"
                        >
                          {myClasses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <SubmitButton
                          pendingText="승인 중…"
                          className="rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-dark"
                        >
                          승인
                        </SubmitButton>
                      </div>
                    </form>
                    <form action={rejectStudent} className="mt-1 text-right">
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="studentId" value={s.id} />
                      <button className="text-xs text-slate-400 hover:text-red-500">
                        거절
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 가입 전 학생 (Student Card 에서 들어옴) */}
          {invited.length > 0 && (
            <Link
              href="/teacher/roster"
              className="mt-3 flex items-center gap-2 rounded-xl border border-brand/30 bg-brand-light px-3 py-2 text-sm text-brand hover:bg-blue-100"
            >
              <span className="min-w-0 flex-1">
                <b>가입 전 학생 {invited.length}명</b>
                <span className="block truncate text-xs text-slate-500">
                  {invited.map((s) => s.name).join(", ")}
                </span>
              </span>
              <span className="shrink-0 text-xs">가입 안내 보내기 →</span>
            </Link>
          )}

          {/* 승인된 학생 목록 */}
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {approved.length === 0 && (
              <li className="p-4 text-center text-sm text-slate-400">
                아직 승인된 학생이 없어요
              </li>
            )}
            {approved.map((s) => (
              <li key={s.id} className="px-4 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="min-w-0">
                    <span className="inline-block w-8 text-slate-400">
                      {s.number ?? "-"}
                    </span>
                    {s.name}
                    {s.username && (
                      <span className="ml-2 text-xs text-slate-400">
                        @{s.username}
                      </span>
                    )}
                    <span
                      className="ml-2 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
                      title="모은 쿠폰 (과제 적립 + 특별 쿠폰)"
                    >
                      🎟️ {couponCount.get(s.id) ?? 0}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    {canManage && s.username && (
                      <form action={resetStudentPassword}>
                        <input type="hidden" name="classId" value={classId} />
                        <input type="hidden" name="studentId" value={s.id} />
                        <button className="text-xs text-slate-400 hover:text-brand">
                          비번 재설정
                        </button>
                      </form>
                    )}
                    {canManage && (
                      <form action={deleteStudent}>
                        <input type="hidden" name="classId" value={classId} />
                        <input type="hidden" name="studentId" value={s.id} />
                        <button className="text-xs text-slate-400 hover:text-red-500">
                          삭제
                        </button>
                      </form>
                    )}
                  </span>
                </div>

                {/* 학부모 열람 링크 */}
                <div className="mt-1.5 flex items-center gap-2 pl-8">
                  <span className="shrink-0 text-xs text-slate-400">
                    👨‍👩‍👧 학부모
                  </span>
                  {s.parent_token ? (
                    <>
                      <input
                        id={`plink-${s.id}`}
                        readOnly
                        value={`${base}/parent/${s.parent_token}`}
                        className="min-w-0 flex-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-500"
                      />
                      <CopyButton
                        targetId={`plink-${s.id}`}
                        className="shrink-0 rounded border border-slate-300 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                      />
                    </>
                  ) : (
                    <span className="flex-1 text-[11px] text-slate-400">
                      아직 링크가 없어요
                    </span>
                  )}
                  {canManage && (
                    <form action={regenerateParentToken} className="shrink-0">
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="studentId" value={s.id} />
                      <ConfirmSubmitButton
                        message={
                          s.parent_token
                            ? "링크를 새로 만들까요?\n\n기존에 학부모께 보낸 링크는 즉시 사용할 수 없게 됩니다."
                            : "학부모 열람 링크를 만들까요?"
                        }
                        className="whitespace-nowrap text-[11px] text-slate-400 hover:text-brand"
                      >
                        {s.parent_token ? "재발급" : "발급"}
                      </ConfirmSubmitButton>
                    </form>
                  )}
                </div>

                {/* 학부모 연락처 (알림톡 발송용) */}
                <div className="mt-1.5 flex items-center gap-2 pl-8">
                  <span className="shrink-0 text-xs text-slate-400">
                    📱 연락처
                  </span>
                  {canManage ? (
                    <form
                      action={saveParentPhone}
                      className="flex min-w-0 flex-1 items-center gap-1.5"
                    >
                      <input type="hidden" name="classId" value={classId} />
                      <input type="hidden" name="studentId" value={s.id} />
                      <input
                        name="phone"
                        defaultValue={s.parent_phone ?? ""}
                        placeholder="010-1234-5678"
                        inputMode="numeric"
                        className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-[11px] focus:border-brand focus:outline-none"
                      />
                      <SubmitButton
                        pendingText="저장 중…"
                        className="whitespace-nowrap text-[11px] text-slate-400 hover:text-brand"
                      >
                        저장
                      </SubmitButton>
                    </form>
                  ) : (
                    <span className="min-w-0 flex-1 text-[11px] text-slate-500">
                      {s.parent_phone || "—"}
                    </span>
                  )}
                </div>

                {/* 보너스 쿠폰 지급 (보조강사도 할 수 있다) */}
                <div className="mt-1.5 flex items-center gap-2 pl-8">
                  <span className="text-xs text-slate-400">🎟️ 특별 쿠폰</span>
                  <form action={grantCoupon}><input type="hidden" name="requestId" value={crypto.randomUUID()} /><input name="reason" aria-label="쿠폰 지급·회수 사유" placeholder="쿠폰 사유 (필수)" required maxLength={100} className="w-36 rounded border px-2 py-1 text-sm" />
                    <input type="hidden" name="classId" value={classId} />
                    <input type="hidden" name="studentId" value={s.id} />
                    <input type="hidden" name="delta" value="-1" />
                    <button
                      disabled={(s.bonus_coupons ?? 0) <= 0}
                      className="h-6 w-6 rounded border border-slate-200 text-sm leading-none text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                      title="특별 쿠폰 회수"
                    >
                      −
                    </button>
                  </form>
                  <span className="min-w-4 text-center text-sm font-semibold text-violet-600 tabular-nums">
                    {s.bonus_coupons ?? 0}
                  </span>
                  <form action={grantCoupon}><input type="hidden" name="requestId" value={crypto.randomUUID()} /><input name="reason" aria-label="쿠폰 지급·회수 사유" placeholder="쿠폰 사유 (필수)" required maxLength={100} className="w-36 rounded border px-2 py-1 text-sm" />
                    <input type="hidden" name="classId" value={classId} />
                    <input type="hidden" name="studentId" value={s.id} />
                    <input type="hidden" name="delta" value="1" />
                    <button
                      className="h-6 w-6 rounded border border-violet-300 bg-violet-50 text-sm leading-none text-violet-600 hover:bg-violet-100"
                      title="특별 쿠폰 주기"
                    >
                      +
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
          {withdrawn.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px] text-slate-400">
                비활성 학생 {withdrawn.length}명 (Student Card 에서 빠짐 ·
                기록은 그대로)
              </summary>
              <p className="mt-1 text-xs text-slate-500">
                {withdrawn.map((s) => s.name).join(", ")}
              </p>
            </details>
          )}
          <p className="mt-2 text-[11px] text-slate-400">
            🎟️ 특별 쿠폰은 과제 제출로 쌓이는 쿠폰과 별개로 선생님이 직접 주는
            쿠폰이에요. 학생 쿠폰함에{" "}
            <b className="text-violet-500">보라색 테두리</b>로 표시됩니다.
          </p>
        </section>

        {/* 과제(지문) */}
        <section>
          <h2 className="font-semibold">과제 ({assignments?.length ?? 0})</h2>
          {canManage && (
            <details id="maeil-create" className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-sm font-medium text-brand">
                + 새 지문 등록 (타이핑 / PDF · AI 문장 선별)
              </summary>
              <div className="mt-3">
                <PassageComposer classId={classId} wavenetEnabled={waveNetTestEnabled()} />
              </div>
            </details>
          )}

          <ul className="mt-3 space-y-2">
            {(!assignments || assignments.length === 0) && (
              <li className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-400">
                등록된 과제가 없어요
              </li>
            )}
            {assignments?.map((a) => (
              <AssignmentCard
                key={a.id}
                a={a as unknown as AssignmentRow}
                classId={classId}
                today={today}
                canManage={canManage}
              />
            ))}
          </ul>

          {/* 마감 과제 보관함 */}
          <Link
            href={`/teacher/classes/${classId}/archive`}
            className="mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 transition hover:border-brand hover:bg-brand-light hover:text-brand"
          >
            <span>
              🗂️ 마감 과제 보관함
              {archivedAssignments ? ` (${archivedAssignments}개)` : ""}
            </span>
            <span className="text-xs text-slate-400">보러 가기 →</span>
          </Link>
          <p className="mt-1 text-[11px] text-slate-400">
            마감 후 {ARCHIVE_AFTER_DAYS}일이 지난 과제는 보관함으로 옮겨져요.
            제출 내역과 점수는 그대로 남아 있어요.
          </p>
        </section>
      </div>
    </main>
  );
}
