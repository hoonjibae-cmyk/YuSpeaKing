import "server-only";
import { assessPronunciation } from "./pronunciation";
import { assessPronunciationOpenAI } from "./pronunciation-openai";

// Shared recognition and pronunciation scores. Only the submission caller persists results.
export async function assessSpeech(wav: Buffer, text: string, transient = false) {
  if (process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION) {
    try {
      const scores = await assessPronunciation(wav, text, !transient);
      return { scores, alignmentOnly: false };
    } catch (e) {
      if (!transient) console.error("[평가] Azure 발음평가 실패 → OpenAI 대체 평가로 전환:", e);
    }
  }
  return { scores: await assessPronunciationOpenAI(wav, text), alignmentOnly: true };
}
