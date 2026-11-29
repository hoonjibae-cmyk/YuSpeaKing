import "server-only";
import {sendMaeilNotice,sendMaeilReportImage} from "./maeil-slack-relay";

// The old token performs directory lookup only; all writes use the Maeil bot.
async function recipientId(email:string|null|undefined):Promise<string>{
 const token=process.env.SLACK_BOT_TOKEN;
 if(!token||!email)throw Error('RECIPIENT_UNAVAILABLE');
 const r=await fetch('https://slack.com/api/users.lookupByEmail?email='+encodeURIComponent(email),{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(10000)});
 const data=await r.json();if(!r.ok||!data.ok||!data.user?.id||data.user.deleted||data.user.is_bot)throw Error('RECIPIENT_UNAVAILABLE');
 return data.user.id;
}
export const slackRecipientId=recipientId;
export async function notifyTeacher(email:string|null|undefined,text:string):Promise<boolean>{
 try{
  await sendMaeilNotice(await recipientId(email),text);return true;
 }catch{console.error('[maeil-slack] notification delivery unconfirmed; no legacy bot fallback');return false;}
}

// The renderer and recipients are unchanged. The verified Maeil bot uploads the PNG.
export async function notifyTeacherImage(email:string|null|undefined,png:ArrayBuffer,opts:{filename:string;title:string;comment:string;fallbackText:string}):Promise<{ok:boolean;fellBackTo?:string}>{
 try{return{ok:true,...await sendMaeilReportImage(await recipientId(email),png,opts)};}
 catch{console.error('[maeil-slack] image delivery unconfirmed; no duplicate or legacy bot fallback');return{ok:false};}
}

export interface SlackMember {
  id: string;
  /** 화면에 보일 이름 (실명 > 표시이름 > 계정명) */
  name: string;
  email: string;
}

// 목록을 못 읽어도 설정 화면은 열려야 하므로 예외 대신 null 을 돌려준다.
// 부르는 쪽은 null 이면 직접 적는 칸을 보여 준다.
export async function listSlackMembers(): Promise<SlackMember[] | null> {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) return null;

  const members: SlackMember[] = [];
  let cursor = "";

  try {
    // 멤버가 많으면 나눠서 준다. 몇 백 명 규모라 두세 번이면 끝난다.
    for (let page = 0; page < 10; page++) {
      const url = new URL("https://slack.com/api/users.list");
      url.searchParams.set("limit", "200");
      if (cursor) url.searchParams.set("cursor", cursor);

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const j = (await res.json()) as {
        ok: boolean;
        error?: string;
        members?: Array<{
          id: string;
          deleted?: boolean;
          is_bot?: boolean;
          name?: string;
          real_name?: string;
          profile?: {
            email?: string;
            real_name?: string;
            display_name?: string;
          };
        }>;
        response_metadata?: { next_cursor?: string };
      };
      if (!j.ok) {
        console.error("[slack] users.list 실패:", j.error);
        return null;
      }

      for (const m of j.members ?? []) {
        // 봇·탈퇴자·이메일 없는 계정은 DM 대상이 아니다
        if (m.deleted || m.is_bot || m.id === "USLACKBOT") continue;
        const email = m.profile?.email;
        if (!email) continue;
        members.push({
          id: m.id,
          name:
            m.profile?.real_name ||
            m.real_name ||
            m.profile?.display_name ||
            m.name ||
            email,
          email,
        });
      }

      cursor = j.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
  } catch (e) {
    console.error("[slack] 멤버 목록 조회 오류:", e);
    return null;
  }

  return members.sort((a, b) => a.name.localeCompare(b.name, "ko"));
}
