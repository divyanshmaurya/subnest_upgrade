// The contract between the browser and POST /api/ai.
// The client sends only { task, input }; prompts live on the server, keyed by task.

import type { AskAnswer, InquiryExtraction, MemoExtraction, ReplyDraft } from './types.js';
import type { AskInput } from './askTools.js';
import type { MemoInput } from './memo.js';
import type { BuildingQueryContext, BuildingQueryParse } from './buildingQuery.js';

export const MAX_INPUT_CHARS = 24_000;
export const MAX_OUTPUT_TOKENS = 4_000;
export const CLIENT_TIMEOUT_MS = 25_000;
/** Voice clips: base64 WAV, 16 kHz mono, about 40 seconds at most. */
export const MAX_AUDIO_CHARS = 1_800_000;
/** Text sent to speech synthesis in one request. */
export const MAX_SPEAK_CHARS = 1_500;

export interface ChatInput extends AskInput {
  /** Spoken conversation: short, plain sentences that read well aloud. */
  voice?: boolean;
}
export interface TranscribeInput {
  /** Base64 audio, without a data: prefix. */
  audio: string;
  mimeType: string;
}
export interface SpeakInput {
  text: string;
  voice?: string;
}
export interface SpeakOutput {
  /** Base64 WAV audio. */
  audio: string;
  mimeType: 'audio/wav';
}

export interface ReplyInput {
  inquiryId: string;
  inquiryText: string;
  languageCode: string;
  languageName: string;
  contactName: string | null;
  company: string | null;
  routing: 'hot' | 'warm' | 'cold';
  /** Suites the code matched, pre-formatted in English. */
  suites: string[];
  /** The same suites formatted in the inquiry's language (English if not supported). */
  suitesLocal: string[];
  /** Tour times the code picked, formatted in English and in the inquiry's language. */
  tourSlotsEnglish: string[];
  tourSlotsLocal: string[];
  missingInfo: string[];
  senderName: string;
}

export interface TaskMap {
  ping: { input: Record<string, never>; output: { live: boolean; model: string } };
  extractMemo: { input: { text: string }; output: MemoExtraction };
  draftMemo: { input: MemoInput; output: { memo: string } };
  extractInquiry: { input: { id: string; text: string }; output: InquiryExtraction };
  draftReply: { input: ReplyInput; output: ReplyDraft };
  ask: { input: AskInput; output: AskAnswer };
  chat: { input: ChatInput; output: AskAnswer };
  transcribe: { input: TranscribeInput; output: { text: string } };
  speak: { input: SpeakInput; output: SpeakOutput };
  /** Plain-English building search: returns a validated filter object only, never a query. */
  parseBuildingQuery: { input: { text: string; context: BuildingQueryContext }; output: BuildingQueryParse };
}

export type AITask = keyof TaskMap;
export type TaskInput<K extends AITask> = TaskMap[K]['input'];
export type TaskOutput<K extends AITask> = TaskMap[K]['output'];

export const AI_TASKS: AITask[] = ['ping', 'extractMemo', 'draftMemo', 'extractInquiry', 'draftReply', 'ask', 'chat', 'transcribe', 'speak', 'parseBuildingQuery'];

export type { AskInput };

export function isAITask(x: unknown): x is AITask {
  return typeof x === 'string' && (AI_TASKS as string[]).includes(x);
}
