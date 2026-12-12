// A live voice conversation: the microphone streams to the speech model and its voice streams
// back, so replies start in about a second and can be interrupted by talking. The connection
// uses a single-use token from our server (the API key never reaches the browser), and the
// model's data lookups run here, through the same tools as the typed chat.

import type { LiveToken } from '../../shared/aiContract';
import { unlockAudio } from './voice';

export interface LiveTurn {
  user: string;
  reply: string;
}

export interface LiveCallbacks {
  onState(state: 'listening' | 'thinking' | 'speaking'): void;
  /** 0..1 microphone level for the orb. */
  onLevel(level: number): void;
  /** What has been heard so far in this turn. */
  onHeard(text: string): void;
  /** The reply's words so far in this turn. */
  onReply(text: string): void;
  /** Runs one data lookup and returns its result. `heard` is what the user has said this turn. */
  onTool(name: string, args: Record<string, unknown>, heard: string): unknown;
  onTurn(turn: LiveTurn): void;
  /** The conversation ended: by the user (null) or for a reason to show. */
  onEnd(reason: string | null): void;
}

export interface LiveSession {
  stop(): void;
  /** Cut the current reply short and listen. */
  interrupt(): void;
}

interface ServerMessage {
  setupComplete?: unknown;
  serverContent?: {
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
  toolCall?: { functionCalls?: { id?: string; name: string; args?: Record<string, unknown> }[] };
  goAway?: unknown;
}

const OPEN_TIMEOUT_MS = 8_000;
const REPLY_RATE = 24_000;

export function pcm16Base64(samples: Float32Array): string {
  const i16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(i16.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64Pcm16(b64: string): Float32Array {
  const bin = atob(b64);
  const out = new Float32Array(Math.floor(bin.length / 2));
  for (let i = 0; i < out.length; i++) {
    const v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
    out[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
  }
  return out;
}

/** Opens the socket and waits until the model is ready. Rejects if that does not happen in time. */
function connect(tok: LiveToken): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${tok.url}?access_token=${tok.token}`);
    ws.binaryType = 'arraybuffer';
    const fail = (why: string) => {
      clearTimeout(timer);
      ws.onclose = ws.onerror = ws.onmessage = null;
      ws.close();
      reject(new Error(why));
    };
    const timer = setTimeout(() => fail('Live voice did not answer'), OPEN_TIMEOUT_MS);
    ws.onopen = () => ws.send(JSON.stringify({ setup: { model: `models/${tok.model}`, generationConfig: { responseModalities: ['AUDIO'] } } }));
    ws.onerror = () => fail('Live voice could not connect');
    ws.onclose = (e) => fail(`Live voice closed (${e.code})`);
    ws.onmessage = (e) => {
      if (!parse(e.data)?.setupComplete) return;
      clearTimeout(timer);
      ws.onclose = ws.onerror = ws.onmessage = null;
      resolve(ws);
    };
  });
}

function parse(data: unknown): ServerMessage | null {
  try {
    return JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data as ArrayBuffer)) as ServerMessage;
  } catch {
    return null;
  }
}

/** Call after a click (audio needs one). Rejects if the microphone or the connection fails. */
export async function startLiveVoice(getToken: () => Promise<LiveToken>, cb: LiveCallbacks, cancel?: AbortSignal): Promise<LiveSession> {
  const ctx = unlockAudio();
  if (!ctx) throw new Error('Audio is not supported in this browser');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  // The microphone is on from here. What is said while the connection opens is kept and sent first.
  let ws: WebSocket | null = null;
  const early: string[] = [];

  let ended = false;
  let heard = '';
  let reply = '';
  let nextStart = 0;
  let lastLevelAt = 0;
  let replyDone = true;
  /** After an interruption from the screen, the rest of that reply is dropped. */
  let muted = false;
  const playing = new Set<AudioBufferSourceNode>();

  const silence = () => {
    for (const s of playing) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    playing.clear();
    nextStart = 0;
  };

  const play = (b64: string, rate: number) => {
    const samples = base64Pcm16(b64);
    if (!samples.length) return;
    const buffer = ctx.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    nextStart = Math.max(nextStart, ctx.currentTime);
    src.start(nextStart);
    nextStart += buffer.duration;
    playing.add(src);
    src.onended = () => {
      playing.delete(src);
      if (!playing.size && replyDone && !ended) cb.onState('listening');
    };
  };

  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);
  const mimeType = `audio/pcm;rate=${ctx.sampleRate}`;
  proc.onaudioprocess = (e) => {
    if (ended) return;
    const data = e.inputBuffer.getChannelData(0);
    const chunk = JSON.stringify({ realtimeInput: { audio: { data: pcm16Base64(data), mimeType } } });
    if (!ws) early.push(chunk);
    else if (ws.readyState === WebSocket.OPEN) ws.send(chunk);
    const now = performance.now();
    if (now - lastLevelAt < 90) return;
    lastLevelAt = now;
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    cb.onLevel(Math.min(1, Math.sqrt(sum / data.length) / 0.12));
  };

  const flush = () => {
    const turn = { user: heard.trim(), reply: reply.trim() };
    heard = '';
    reply = '';
    if (turn.user || turn.reply) cb.onTurn(turn);
  };

  const micOff = () => {
    proc.onaudioprocess = null;
    source.disconnect();
    proc.disconnect();
    mute.disconnect();
    stream.getTracks().forEach((t) => t.stop());
  };

  try {
    if (ctx.state === 'suspended') await ctx.resume();
    cb.onState('listening');
    // Stopping while it connects turns the microphone off at once, and drops the socket if it still opens.
    const opening = getToken().then(connect);
    const cancelled = new Promise<never>((_, reject) => {
      const stop = () => {
        opening.then((w) => w.close(), () => {});
        reject(new Error('Cancelled'));
      };
      if (cancel?.aborted) stop();
      else cancel?.addEventListener('abort', stop, { once: true });
    });
    ws = await Promise.race([opening, cancelled]);
  } catch (e) {
    ended = true;
    micOff();
    throw e;
  }
  const socket = ws;
  for (const chunk of early.splice(0)) socket.send(chunk);

  const end = (reason: string | null) => {
    if (ended) return;
    ended = true;
    micOff();
    silence();
    socket.onclose = socket.onerror = socket.onmessage = null;
    socket.close();
    flush();
    cb.onEnd(reason);
  };

  socket.onerror = () => end('The voice connection was lost. Tap the microphone to carry on.');
  socket.onclose = () => end('The voice conversation ended. Tap the microphone to carry on.');
  socket.onmessage = (e) => {
    const msg = parse(e.data);
    if (!msg || ended) return;
    if (msg.toolCall?.functionCalls?.length) {
      cb.onState('thinking');
      const functionResponses = msg.toolCall.functionCalls.map((c) => {
        let result: unknown;
        try {
          result = cb.onTool(c.name, c.args ?? {}, heard);
        } catch {
          result = { error: `${c.name} could not run` };
        }
        return { id: c.id, name: c.name, response: { result } };
      });
      socket.send(JSON.stringify({ toolResponse: { functionResponses } }));
    }
    const sc = msg.serverContent;
    if (!sc) return;
    if (sc.inputTranscription?.text) {
      heard += sc.inputTranscription.text;
      cb.onHeard(heard);
    }
    if (sc.outputTranscription?.text) {
      reply += sc.outputTranscription.text;
      cb.onReply(reply);
    }
    for (const part of sc.modelTurn?.parts ?? []) {
      if (!part.inlineData?.data || muted) continue;
      replyDone = false;
      cb.onState('speaking');
      play(part.inlineData.data, Number(/rate=(\d+)/.exec(part.inlineData.mimeType ?? '')?.[1] ?? REPLY_RATE));
    }
    if (sc.interrupted) {
      silence();
      replyDone = true;
      cb.onState('listening');
    }
    if (sc.turnComplete) {
      replyDone = true;
      muted = false;
      flush();
      if (!playing.size) cb.onState('listening');
    }
  };

  return {
    stop: () => end(null),
    interrupt: () => {
      muted = !replyDone;
      silence();
      cb.onState('listening');
    },
  };
}
