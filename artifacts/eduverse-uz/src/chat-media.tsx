import { useEffect, useRef, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { Check, CheckCheck, Mic, Pause, Play, Send, Trash2, Video } from 'lucide-react';
import type { Language } from './school-data';

/*
 * Telegram-like pieces of the parent ↔ teacher chat: read ticks, voice messages and round
 * video notes. Recording uses the phone's own recorder (MediaRecorder); the sound or video
 * is sent as a small file and loaded only when someone taps play.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

export type MediaKind = 'voice' | 'video';
const mediaCache = new Map<string, string>();
export function rememberMedia(id: string, data: string) { mediaCache.set(id, data); }

async function loadMedia(id: string): Promise<string> {
  const known = mediaCache.get(id);
  if (known) return known;
  const response = await customFetch<{ data: string }>(`/api/family-messages/${id}/media`, { method: 'GET' });
  mediaCache.set(id, response.data);
  return response.data;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** ✓ sent, ✓✓ read — like in Telegram. */
export function ReadTicks({ read, language }: { read: boolean; language: Language }) {
  return read
    ? <CheckCheck size={15} className="chat-ticks is-read" aria-label={t(language, 'O‘qildi', 'Прочитано', 'Read')} />
    : <Check size={15} className="chat-ticks" aria-label={t(language, 'Yuborildi', 'Отправлено', 'Sent')} />;
}

/** A voice message: play button, a line of bars and the length. */
export function VoiceBubble({ id, duration, language }: { id: string; duration: number; language: Language }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { audio.current?.pause(); }, []);
  async function toggle() {
    try {
      if (!audio.current) {
        const src = await loadMedia(id);
        const element = new Audio(src);
        element.ontimeupdate = () => setProgress(element.duration && Number.isFinite(element.duration) ? element.currentTime / element.duration : element.currentTime / Math.max(1, duration));
        element.onended = () => { setPlaying(false); setProgress(0); };
        audio.current = element;
      }
      if (playing) { audio.current.pause(); setPlaying(false); } else { await audio.current.play(); setPlaying(true); }
    } catch { setFailed(true); }
  }
  // Bars of a fixed pattern from the id: every message looks a little different.
  const bars = Array.from({ length: 28 }, (_, index) => 30 + ((id.charCodeAt(index % id.length) * (index + 7)) % 70));
  return (
    <div className="chat-voice">
      <button type="button" className="chat-play" onClick={() => void toggle()} aria-label={playing ? t(language, 'Pauza', 'Пауза', 'Pause') : t(language, 'Tinglash', 'Слушать', 'Play')}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <span className="chat-wave" aria-hidden="true">{bars.map((height, index) => <i key={index} style={{ height: `${height}%` }} className={index / bars.length < progress ? 'on' : ''} />)}</span>
      <small>{failed ? t(language, 'Ochilmadi', 'Не открылось', 'Failed') : clock(duration)}</small>
    </div>
  );
}

/** A round video note: tap to play with sound. */
export function VideoNote({ id, duration, language }: { id: string; duration: number; language: Language }) {
  const [src, setSrc] = useState<string | null>(mediaCache.get(id) ?? null);
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  async function toggle() {
    if (!src) { try { setSrc(await loadMedia(id)); setPlaying(true); } catch { /* stays closed */ } return; }
    const element = video.current;
    if (!element) return;
    if (element.paused) { void element.play(); setPlaying(true); } else { element.pause(); setPlaying(false); }
  }
  useEffect(() => { if (src && playing) void video.current?.play().catch(() => setPlaying(false)); }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button type="button" className={`chat-video ${playing ? 'is-playing' : ''}`} onClick={() => void toggle()} aria-label={t(language, 'Videoxabarni ko‘rish', 'Смотреть видеосообщение', 'Play the video message')}>
      {src ? <video ref={video} src={src} playsInline onEnded={() => setPlaying(false)} /> : <span className="chat-video-cover"><Video size={26} /></span>}
      {!playing && <span className="chat-video-play"><Play size={20} /></span>}
      <small>{clock(duration)}</small>
    </button>
  );
}

function pickType(kind: MediaKind): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const list = kind === 'voice'
    ? ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']
    : ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return list.find((type) => MediaRecorder.isTypeSupported(type));
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Record a voice message or a video note. Tap the microphone (or camera) to start, then
 * «send» or the bin. Voice up to 2 minutes, video up to 1 minute (like Telegram).
 */
export function MediaRecorderBar({ language, disabled, onSend }: { language: Language; disabled: boolean; onSend: (kind: MediaKind, data: string, duration: number) => Promise<void> }) {
  const [kind, setKind] = useState<MediaKind | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const sendOnStop = useRef(false);
  const preview = useRef<HTMLVideoElement>(null);
  const supported = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  function stopTracks() { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; }
  useEffect(() => () => { sendOnStop.current = false; recorder.current?.state === 'recording' && recorder.current.stop(); stopTracks(); }, []);
  useEffect(() => {
    if (!kind) return;
    const limit = kind === 'voice' ? 120 : 60;
    const timer = window.setInterval(() => {
      const value = Math.floor((Date.now() - started.current) / 1000);
      setSeconds(value);
      if (value >= limit) finish(true);
    }, 250);
    return () => window.clearInterval(timer);
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(next: MediaKind) {
    setError('');
    try {
      const media = await navigator.mediaDevices.getUserMedia(next === 'voice'
        ? { audio: { echoCancellation: true, noiseSuppression: true } }
        : { audio: true, video: { width: { ideal: 320 }, height: { ideal: 320 }, facingMode: 'user', frameRate: { ideal: 24 } } });
      stream.current = media;
      const mimeType = pickType(next);
      const rec = new MediaRecorder(media, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000, ...(next === 'video' ? { videoBitsPerSecond: 220000 } : {}) });
      chunks.current = [];
      rec.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data); };
      rec.onstop = () => {
        const duration = Math.max(1, Math.round((Date.now() - started.current) / 1000));
        const blob = new Blob(chunks.current, { type: rec.mimeType || mimeType || (next === 'voice' ? 'audio/webm' : 'video/webm') });
        stopTracks();
        setKind(null); setSeconds(0);
        if (!sendOnStop.current) return;
        if (blob.size > 2_200_000) { setError(t(language, 'Juda uzun. Qisqaroq yozing.', 'Слишком длинно. Запишите короче.', 'Too long. Record a shorter one.')); return; }
        void toDataUrl(blob).then((data) => onSend(next, data.replace(/;codecs=[^;]*?(?=;base64,)/, ''), duration)).catch(() => setError(t(language, 'Yuborilmadi.', 'Не отправилось.', 'Not sent.')));
      };
      recorder.current = rec;
      started.current = Date.now();
      rec.start(500);
      setKind(next);
      if (next === 'video') window.setTimeout(() => { if (preview.current) { preview.current.srcObject = media; void preview.current.play().catch(() => {}); } }, 30);
    } catch {
      stopTracks();
      setError(next === 'voice'
        ? t(language, 'Mikrofonga ruxsat bering.', 'Разрешите доступ к микрофону.', 'Allow the microphone.')
        : t(language, 'Kamera va mikrofonga ruxsat bering.', 'Разрешите доступ к камере и микрофону.', 'Allow the camera and microphone.'));
    }
  }
  function finish(send: boolean) {
    sendOnStop.current = send;
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
    else { stopTracks(); setKind(null); }
  }

  if (!supported) return null;
  if (kind) {
    return (
      <div className={`chat-recording is-${kind}`}>
        {kind === 'video' && <video ref={preview} className="chat-rec-preview" muted playsInline />}
        <span className="chat-rec-dot" aria-hidden="true" />
        <b>{clock(seconds)}</b>
        <span className="muted chat-rec-hint">{kind === 'voice' ? t(language, 'Ovoz yozilmoqda…', 'Идёт запись голоса…', 'Recording voice…') : t(language, 'Video yozilmoqda…', 'Идёт запись видео…', 'Recording video…')}</span>
        <button type="button" className="btn small" onClick={() => finish(false)} aria-label={t(language, 'Bekor qilish', 'Отменить', 'Cancel')}><Trash2 size={15} /></button>
        <button type="button" className="btn primary" onClick={() => finish(true)} aria-label={t(language, 'Yuborish', 'Отправить', 'Send')}><Send size={16} /></button>
      </div>
    );
  }
  return (
    <>
      <button type="button" className="btn chat-media-btn" disabled={disabled} onClick={() => void start('voice')} aria-label={t(language, 'Ovozli xabar', 'Голосовое сообщение', 'Voice message')} title={t(language, 'Ovozli xabar', 'Голосовое сообщение', 'Voice message')}><Mic size={17} /></button>
      <button type="button" className="btn chat-media-btn" disabled={disabled} onClick={() => void start('video')} aria-label={t(language, 'Videoxabar', 'Видеосообщение', 'Video message')} title={t(language, 'Videoxabar', 'Видеосообщение', 'Video message')}><Video size={17} /></button>
      {error && <span className="chat-rec-error" role="alert">{error}</span>}
    </>
  );
}
