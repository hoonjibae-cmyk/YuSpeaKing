import type { AzureScores } from "./types";

// Matching academy WaveNet recordings are packaged with the demo so it never loads a class.
export const staffSample = {
  title: "Foods of South America",
  passage_text: "South America is a large and fascinating continent.\nMany people know it for its natural beauty.\nHowever, it is also famous for its unique and diverse foods.\nThese different foods come from its many natural environments.\nOne of the most famous foods in South America is beef.\nSouth American beef has great flavor and is not too expensive.\nThis is possible because there is plenty of grassland to raise cattle.\nIn fact, Brazil is the world's largest exporter of beef.\nPeople make many dishes with beef, such as churrasco, or beef barbeque.\nSince South America is surrounded by oceans, people also enjoy many seafood favorites, such as ceviche.",
  sample_audio_url: "/portal-preview/foods.mp3",
  sample_audio_slow_url: "/portal-preview/foods-slow.mp3",
  sample_voice: "en-US-Wavenet-F",
  due_date: null,
};
export const practiceLimit = 120;
export const maxPracticeBytes = 44 + 32000 * practiceLimit;
export type PracticeScore = Omit<AzureScores,"recognizedText"> & { alignmentOnly: boolean };
