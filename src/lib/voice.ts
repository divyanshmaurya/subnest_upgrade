// Browser side of voice chat.
// - recordUtterance(): records the microphone as 16 kHz mono WAV and stops by itself after a
//   pause in speech (simple level-based voice activity detection), or at a hard limit.
// - playWav(): plays the WAV the speak task returns, through one shared AudioContext that is
//   unlocked on the click that starts voice chat (so Safari lets later replies play).
// - speakWithBrowser() / browserRecognizer(): the browser's own speech engines, used as a
//   fallback when Gemini speech is unavailable (a female US-English voice where one exists).

const TARGET_RATE = 16_000;

let sharedCtx: AudioContext | null = null;

/** Call from a click handler: creates or resumes the shared AudioContext. */
export function unlockAudio(): AudioContext | null {
  // Chrome loads system voices lazily; asking early means they're ready for the first reply.
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.getVoices();
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    sharedCtx ??= new AC();
    if (sharedCtx.state === 'suspended') void sharedCtx.resume();
    return sharedCtx;
  } catch {
    return null;
  }
}

export function canRecord(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window.AudioContext !== 'undefined';
}

export interface Recording {
  /** Base64 WAV, no data: prefix. */
  audio: string;
  mimeType: 'audio/wav';
  durationMs: number;
  /** False when the level never rose above the noise floor. */
  hadSpeech: boolean;
}

export interface RecorderHandle {
  /** Resolves when recording ends (auto-stop, stop() or the time limit). */
  result: Promise<Recording>;
  /** End now and keep what was said. */
  stop: () => void;
  /** End now and discard. The result promise rejects with an AbortError. */
  cancel: () => void;
}

export interface RecordOptions {
  /** 0..1 input level, about 10 times a second, for the UI. */
  onLevel?: (level: number) => void;
  /** Called once speech is first detected. */
  onSpeech?: () => void;
  maxMs?: number;
  /** Pause length that ends the utterance once speech has started. */
  silenceMs?: number;
  /** Give up if no speech starts within this time. */
  noSpeechMs?: number;
}

export async function recordUtterance(opts: RecordOptions = {}): Promise<RecorderHandle> {
  const { maxMs = 30_000, silenceMs = 1_300, noSpeechMs = 8_000 } = opts;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = unlockAudio();
  if (!ctx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Audio is not supported in this browser');
  }
  if (ctx.state === 'suspended') await ctx.resume();

  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessorNode is deprecated but runs in every browser without a separate worklet file.
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);

  const chunks: Float32Array[] = [];
  const started = performance.now();
  let noise = 0.008;
  let speaking = false;
  let lastVoice = started;
  let finished = false;
  let lastLevelAt = 0;

  let resolve!: (r: Recording) => void;
  let reject!: (e: Error) => void;
  const result = new Promise<Recording>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  const teardown = () => {
    proc.onaudioprocess = null;
    try {
      source.disconnect();
      proc.disconnect();
      mute.disconnect();
    } catch {
      /* already disconnected */
    }
    stream.getTracks().forEach((t) => t.stop());
  };

  const finish = (keep: boolean) => {
    if (finished) return;
    finished = true;
    teardown();
    if (!keep) {
      const e = new Error('Recording cancelled');
      e.name = 'AbortError';
      reject(e);
      return;
    }
    const pcm = downsample(concat(chunks), ctx.sampleRate, TARGET_RATE);
    resolve({ audio: wavBase64(pcm, TARGET_RATE), mimeType: 'audio/wav', durationMs: performance.now() - started, hadSpeech: speaking });
  };

  proc.onaudioprocess = (e) => {
    if (finished) return;
    const data = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(data));
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const now = performance.now();
    const threshold = Math.max(0.012, noise * 3);
    if (rms > threshold) {
      if (!speaking) opts.onSpeech?.();
      speaking = true;
      lastVoice = now;
    } else if (!speaking) {
      // Track the room's noise floor until the person starts talking.
      noise = noise * 0.9 + rms * 0.1;
    }
    if (now - lastLevelAt > 90) {
      lastLevelAt = now;
      opts.onLevel?.(Math.min(1, rms / 0.12));
    }
    if (speaking && now - lastVoice > silenceMs) finish(true);
    else if (!speaking && now - started > noSpeechMs) finish(true);
    else if (now - started > maxMs) finish(true);
  };

  return { result, stop: () => finish(true), cancel: () => finish(false) };
}

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Averaging decimation: good enough for speech, and avoids aliasing from plain skipping. */
export function downsample(input: Float32Array, from: number, to: number): Float32Array {
  if (from <= to) return input;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += input[j];
    out[i] = b > a ? s / (b - a) : 0;
  }
  return out;
}

/** 16-bit PCM mono WAV, base64. */
export function wavBase64(samples: Float32Array, rate: number): string {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export interface Playback {
  done: Promise<void>;
  stop: () => void;
}

export async function playWav(base64: string): Promise<Playback> {
  const ctx = unlockAudio();
  if (!ctx) throw new Error('Audio is not supported in this browser');
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const buffer = await ctx.decodeAudioData(bytes.buffer);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  let end!: () => void;
  const done = new Promise<void>((r) => (end = r));
  src.onended = () => end();
  src.start();
  return {
    done,
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      end();
    },
  };
}

export function canSpeakWithBrowser(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

// Female US-English system voices, best first (macOS/iOS, Chrome, Windows/Edge).
const PREFERRED_VOICES = [
  /Microsoft (Aria|Jenny|Ava|Emma) Online/i,
  /^Google US English$/i,
  /^(Samantha|Ava|Allison|Susan|Zoe|Nicky)( \(.*\))?$/i,
  /Microsoft (Zira|Aria|Jenny)/i,
];
const MALE = /\b(male|David|Mark|Guy|Alex|Daniel|Fred|Tom|Aaron|Arthur|Eddy|Reed|Rocko|Ralph|Albert|Junior)\b/i;

/** The best female American English voice the browser has, or null. */
export function pickBrowserVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const us = voices.filter((v) => /^en[-_]US$/i.test(v.lang));
  for (const re of PREFERRED_VOICES) {
    const hit = us.find((v) => re.test(v.name)) ?? voices.find((v) => re.test(v.name) && /^en/i.test(v.lang));
    if (hit) return hit;
  }
  return us.find((v) => /female/i.test(v.name)) ?? us.find((v) => !MALE.test(v.name)) ?? null;
}

export function speakWithBrowser(text: string): Playback {
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  const voice = pickBrowserVoice(synth.getVoices());
  if (voice) u.voice = voice;
  u.rate = 1.0;
  u.pitch = 1.0;
  let end!: () => void;
  const done = new Promise<void>((r) => (end = r));
  u.onend = () => end();
  u.onerror = () => end();
  synth.speak(u);
  return {
    done,
    stop: () => {
      synth.cancel();
      end();
    },
  };
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canRecognizeWithBrowser(): boolean {
  return typeof window !== 'undefined' && !!recognitionCtor();
}

/** One utterance through the browser's speech recognizer (fallback when AI is unavailable). */
export function browserRecognizer(onInterim?: (t: string) => void): { result: Promise<string>; stop: () => void; cancel: () => void } {
  const Ctor = recognitionCtor();
  if (!Ctor) return { result: Promise.reject(new Error('Speech recognition is not supported in this browser')), stop: () => {}, cancel: () => {} };
  const rec = new Ctor();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  let text = '';
  let cancelled = false;
  const result = new Promise<string>((resolve, reject) => {
    rec.onresult = (e) => {
      text = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join(' ')
        .trim();
      onInterim?.(text);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      reject(new Error(e.error === 'not-allowed' ? 'Microphone access was blocked' : 'Speech recognition failed'));
    };
    rec.onend = () => {
      if (cancelled) {
        const err = new Error('Recording cancelled');
        err.name = 'AbortError';
        reject(err);
      } else resolve(text);
    };
  });
  rec.start();
  return {
    result,
    stop: () => rec.stop(),
    cancel: () => {
      cancelled = true;
      rec.abort();
    },
  };
}

/** Markdown answer → plain text for speaking. */
export function toSpeech(md: string): string {
  return md
    .replace(/\r/g, '')
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*[-*]\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/[*_`#>]/g, '')
        .trim(),
    )
    .filter(Boolean)
    // Each line or bullet becomes its own sentence, so list items don't run together aloud.
    .map((line) => (/[.!?:;]$/.test(line) ? line : `${line}.`))
    .join(' ')
    .replace(/\s{2,}/g, ' ');
}
