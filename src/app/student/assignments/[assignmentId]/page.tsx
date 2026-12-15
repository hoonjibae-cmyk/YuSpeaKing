import Link from "next/link";
import { displayStudentFeedback } from "@/lib/feedback-name";
import { notFound, redirect } from "next/navigation";
import { requireStudent } from "@/lib/student-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AzureScores } from "@/lib/types";
import WordHighlights from "@/components/WordHighlights";
import {SpeakingPractice} from "@/components/SpeakingPractice";
import { todayKST } from "@/lib/date";

export default async function StudentAssignmentPage({
  params,
}: {
  params: { assignmentId: string };
}) {
  const session = await requireStudent();
  const admin = createAdminClient();

  // 과제·제출 조회는 서로 독립적이라 병렬 처리 (id는 params 로 이미 확정)
  const [assignmentRes, submissionRes] = await Promise.all([
    admin
      .from("assignments")
      .select(
        "id, class_id, title, passage_text, sample_audio_url, sample_audio_slow_url, sample_voice, max_attempts, due_date"
      )
      .eq("id", params.assignmentId)
      .single(),
    admin
      .from("submissions")
      .select(
        "status, overall_score, student_feedback, attempt_count, azure_scores"
      )
      .eq("assignment_id", params.assignmentId)
      .eq("student_id", session.studentId)
      .maybeSingle(),
  ]);

  const assignment = assignmentRes.data;
  const submission = submissionRes.data;

  if (!assignment) notFound();
  if (assignment.class_id !== session.classId) redirect("/student/home");

  const alreadySubmitted =
    !!submission &&
    ["submitted", "evaluating", "evaluated"].includes(submission.status);

  const usedAttempts = submission?.attempt_count ?? 0;
  const MAX_ATTEMPTS = 1; // 제출(분석)은 일괄 1회로 고정
  const remainingAttempts = Math.max(0, MAX_ATTEMPTS - usedAttempts);
  // 마감이 지난 과제는 제출 잠금(음성 청취는 가능)
  const isPast = !!assignment.due_date && assignment.due_date < todayKST();

  return (
    <main className="mx-auto max-w-lg px-6 py-8">
      <Link href="/student/home" className="text-sm text-slate-500 hover:underline">
        ← 과제 목록
      </Link>
      <SpeakingPractice assignment={assignment} alreadySubmitted={alreadySubmitted} remainingAttempts={remainingAttempts} isPast={isPast}/>

      {/* 평가 결과 (M3에서 채워짐) */}
      {submission?.status === "evaluated" && submission.student_feedback && (
        <section className="mt-6 rounded-2xl border border-brand/30 bg-brand-light p-5">
          <h2 className="font-semibold text-brand">AI 발음 피드백 ✨</h2>
          {submission.overall_score != null && (
            <div className="mt-2 text-3xl font-bold text-brand">
              {Math.round(submission.overall_score)}점
            </div>
          )}
          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
            {displayStudentFeedback(submission.student_feedback, session.name)}
          </p>
          {(submission.azure_scores as AzureScores | null)?.words && (
            <div className="mt-3">
              <div className="mb-1 text-xs font-medium text-brand">
                내가 읽은 단어 (색으로 확인해요)
              </div>
              <WordHighlights
                words={(submission.azure_scores as AzureScores).words}
              />
            </div>
          )}
        </section>
      )}
    </main>
  );
}
