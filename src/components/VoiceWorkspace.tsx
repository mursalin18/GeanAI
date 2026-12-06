import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Loader2,
  Mic,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChatMessage, VoiceName } from '../types';
import {
  formatShortTime,
  streamChatMessage,
  synthesizeSpeech,
  transcribeAudioBlob,
} from '../lib/api';

interface VoiceWorkspaceProps {
  chatId: string | null;
  messages: ChatMessage[];
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onChatResolved: (chatId: string, title?: string) => void;
  onRefreshHistory: () => Promise<void>;
  voiceName: VoiceName;
  onVoiceNameChange: (voice: VoiceName) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const VOICES: Array<{ name: VoiceName; character: string }> = [
  { name: 'Kore', character: 'Clear · Balanced' },
  { name: 'Zephyr', character: 'Bright · Conversational' },
  { name: 'Puck', character: 'Warm · Energetic' },
  { name: 'Charon', character: 'Calm · Measured' },
  { name: 'Fenrir', character: 'Deep · Grounded' },
];

type VoiceStage = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

export function VoiceWorkspace({
  chatId,
  messages,
  onMessagesChange,
  onChatResolved,
  onRefreshHistory,
  voiceName,
  onVoiceNameChange,
  onNotify,
}: VoiceWorkspaceProps) {
  const [stage, setStage] = useState<VoiceStage>('idle');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [textFallback, setTextFallback] = useState('');
  const [level, setLevel] = useState(0);
  const [previewingVoice, setPreviewingVoice] = useState<VoiceName | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const levelRef = useRef(0);
  const stageRef = useRef<VoiceStage>('idle');
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  stageRef.current = stage;

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Recording timer
  useEffect(() => {
    if (stage !== 'listening') {
      setElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [stage]);

  // Smooth interactive radial voice visualizer canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    let phase = 0;
    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 240;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      if (analyserRef.current && stageRef.current === 'listening') {
        const buf = new Uint8Array(analyserRef.current.frequencyBinCount);
        analyserRef.current.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        const normalized = Math.min(1, sum / (buf.length * 95));
        levelRef.current = levelRef.current * 0.72 + normalized * 0.28;
      } else if (stageRef.current === 'speaking') {
        const wave = prefersReduced
          ? 0.35
          : 0.32 + Math.abs(Math.sin(phase * 2.8)) * 0.34 + Math.abs(Math.cos(phase * 4.1)) * 0.16;
        levelRef.current = levelRef.current * 0.8 + wave * 0.2;
      } else if (
        stageRef.current === 'thinking' ||
        stageRef.current === 'transcribing'
      ) {
        const pulse = prefersReduced ? 0.2 : 0.18 + Math.sin(phase * 2) * 0.08;
        levelRef.current = levelRef.current * 0.85 + pulse * 0.15;
      } else {
        levelRef.current = levelRef.current * 0.88;
      }

      const amp = levelRef.current;
      const cx = size / 2;
      const cy = size / 2;

      // Ambient gradient aura
      const aura = ctx.createRadialGradient(
        cx,
        cy,
        28,
        cx,
        cy,
        88 + amp * 30,
      );
      aura.addColorStop(0, 'rgba(99, 102, 241, 0.34)');
      aura.addColorStop(0.55, 'rgba(124, 58, 237, 0.16)');
      aura.addColorStop(1, 'rgba(7, 9, 15, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, 88 + amp * 30, 0, Math.PI * 2);
      ctx.fill();

      // Concentric harmonic wave rings
      const barCount = 48;
      const baseRadius = 56 + amp * 12;
      for (let ring = 0; ring < 2; ring++) {
        ctx.beginPath();
        for (let i = 0; i <= barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2;
          const harmonic =
            Math.sin(angle * (ring === 0 ? 4 : 6) + phase * (ring === 0 ? 1.7 : -1.3)) *
              (ring === 0 ? 7 : 5) *
              (0.18 + amp * 1.45) +
            Math.cos(angle * 3 - phase * 1.1) * 3 * amp;
          const r = baseRadius + ring * 14 + harmonic;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle =
          ring === 0
            ? 'rgba(96, 165, 250, 0.65)'
            : 'rgba(167, 139, 250, 0.32)';
        ctx.lineWidth = ring === 0 ? 1.8 : 1.2;
        ctx.stroke();
      }

      // Core orb
      const orbGrad = ctx.createLinearGradient(
        cx - 46,
        cy - 46,
        cx + 46,
        cy + 46,
      );
      orbGrad.addColorStop(0, '#2563EB');
      orbGrad.addColorStop(0.5, '#4F46E5');
      orbGrad.addColorStop(1, '#7C3AED');
      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, 46 + amp * 6, 0, Math.PI * 2);
      ctx.fill();

      if (!prefersReduced) {
        phase += 0.032;
      }
      setLevel(amp);
      rafRef.current = requestAnimationFrame(render);
    };

    rafRef.current = requestAnimationFrame(render);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      activeAudioRef.current?.pause();
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      }
      void audioCtxRef.current?.close();
    };
  }, []);

  const stopPlayback = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (stage === 'speaking') setStage('idle');
  };

  const speakReply = useCallback(
    async (text: string, chosenVoice: VoiceName) => {
      setStage('speaking');
      try {
        const wavBlob = await synthesizeSpeech(text, chosenVoice);
        const url = URL.createObjectURL(wavBlob);
        const audio = new Audio(url);
        activeAudioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          activeAudioRef.current = null;
          setStage('idle');
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          activeAudioRef.current = null;
          setStage('idle');
        };
        await audio.play();
      } catch (err) {
        setStage('idle');
        onNotify(
          err instanceof Error
            ? err.message
            : 'Could not synthesize voice audio.',
          'error',
        );
      }
    },
    [onNotify],
  );

  const runVoiceTurn = useCallback(
    async (spokenText: string) => {
      const cleaned = spokenText.trim();
      if (!cleaned) {
        setStage('idle');
        return;
      }

      setStage('thinking');
      const tempUserId = `v-user-${Date.now()}`;
      const tempAsstId = `v-asst-${Date.now()}`;
      let resolvedAsstId = tempAsstId;
      let replyText = '';

      onMessagesChange((prev) => [
        ...prev,
        {
          id: tempUserId,
          role: 'user',
          content: cleaned,
          createdAt: new Date().toISOString(),
          mode: 'voice',
        },
        {
          id: tempAsstId,
          role: 'assistant',
          content: '',
          createdAt: new Date().toISOString(),
          mode: 'voice',
        },
      ]);

      try {
        await streamChatMessage(
          {
            chatId: chatId ?? undefined,
            mode: 'voice',
            message: cleaned,
            thinkingDepth: 'low',
          },
          {
            onMeta: (meta) => {
              resolvedAsstId = meta.assistantMessageId;
              onChatResolved(meta.chatId);
              onMessagesChange((prev) =>
                prev.map((m) => {
                  if (m.id === tempUserId) return meta.userMessage;
                  if (m.id === tempAsstId) {
                    return { ...m, id: meta.assistantMessageId };
                  }
                  return m;
                }),
              );
            },
            onChunk: (chunk) => {
              replyText += chunk;
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === resolvedAsstId
                    ? { ...m, content: m.content + chunk }
                    : m,
                ),
              );
            },
            onDone: (done) => {
              replyText = done.assistantMessage.content;
              onChatResolved(done.chatId, done.title);
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === resolvedAsstId ? done.assistantMessage : m,
                ),
              );
              void onRefreshHistory();
            },
            onError: (errMsg) => {
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === resolvedAsstId
                    ? { ...m, content: errMsg, error: true }
                    : m,
                ),
              );
              onNotify(errMsg, 'error');
              replyText = '';
            },
          },
        );

        if (replyText && autoSpeak) {
          await speakReply(replyText, voiceName);
        } else {
          setStage('idle');
        }
      } catch (err) {
        setStage('idle');
        onNotify(
          err instanceof Error ? err.message : 'Voice request failed.',
          'error',
        );
      }
    },
    [
      autoSpeak,
      chatId,
      onChatResolved,
      onMessagesChange,
      onNotify,
      onRefreshHistory,
      speakReply,
      voiceName,
    ],
  );

  const toggleRecording = async () => {
    if (stage === 'speaking') {
      stopPlayback();
      return;
    }
    if (stage === 'listening') {
      recorderRef.current?.stop();
      return;
    }
    if (stage !== 'idle') return;

    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify(
        'Microphone capture is unavailable here. Use the text box below to chat with voice replies.',
        'info',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        analyserRef.current = null;
        void audioCtxRef.current?.close();
        audioCtxRef.current = null;

        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 450) {
          setStage('idle');
          onNotify('Recording was too short. Hold or speak a little longer.', 'info');
          return;
        }
        setStage('transcribing');
        try {
          const transcript = await transcribeAudioBlob(blob);
          if (!transcript) {
            setStage('idle');
            onNotify('No speech detected in the recording.', 'info');
            return;
          }
          await runVoiceTurn(transcript);
        } catch (err) {
          setStage('idle');
          onNotify(
            err instanceof Error ? err.message : 'Audio transcription failed.',
            'error',
          );
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setStage('listening');
    } catch {
      onNotify(
        'Microphone permission denied. You can also type below to get spoken replies.',
        'error',
      );
    }
  };

  const handlePreviewVoice = async (name: VoiceName) => {
    onVoiceNameChange(name);
    if (stage !== 'idle') return;
    stopPlayback();
    setPreviewingVoice(name);
    try {
      const wav = await synthesizeSpeech(
        `Hi, I'm ${name}, your GeanAI voice assistant. How can I help today?`,
        name,
      );
      const url = URL.createObjectURL(wav);
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPreviewingVoice(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPreviewingVoice(null);
      };
      await audio.play();
    } catch (err) {
      setPreviewingVoice(null);
      onNotify(
        err instanceof Error ? err.message : 'Unable to preview voice.',
        'error',
      );
    }
  };

  const stageHeading: Record<VoiceStage, string> = {
    idle: 'Tap to speak with GeanAI',
    listening: `Listening · ${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`,
    transcribing: 'Transcribing your voice…',
    thinking: 'Formulating response…',
    speaking: `Speaking as ${voiceName}`,
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
      {/* Left/Center Voice Stage */}
      <section className="flex flex-col items-center justify-between flex-1 min-h-0 px-4 sm:px-8 py-6 gean-aurora overflow-y-auto">
        {/* Voice persona bar */}
        <div className="w-full max-w-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {VOICES.map((v) => {
              const active = v.name === voiceName;
              return (
                <button
                  key={v.name}
                  type="button"
                  onClick={() => void handlePreviewVoice(v.name)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#182138] text-white font-medium border border-indigo-500/55'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  {previewingVoice === v.name && (
                    <Loader2 className="w-3 h-3 animate-spin text-indigo-400" />
                  )}
                  <span>{v.name}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAutoSpeak((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-[#0E1424] text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            {autoSpeak ? (
              <Volume2 className="w-3.5 h-3.5 text-indigo-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>Auto-speak {autoSpeak ? 'on' : 'off'}</span>
          </button>
        </div>

        {/* Interactive Radial Orb */}
        <div className="my-6 flex flex-col items-center text-center">
          <button
            type="button"
            onClick={() => void toggleRecording()}
            disabled={stage === 'transcribing' || stage === 'thinking'}
            aria-label={
              stage === 'listening'
                ? 'Stop recording and send'
                : stage === 'speaking'
                  ? 'Stop speaking'
                  : 'Start voice recording'
            }
            className="relative flex items-center justify-center w-[240px] h-[240px] rounded-full cursor-pointer disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-indigo-400"
          >
            <canvas
              ref={canvasRef}
              className="w-[240px] h-[240px] pointer-events-none"
            />
            <span
              className="absolute flex items-center justify-center text-white transition-transform duration-150"
              style={{ transform: `scale(${1 + level * 0.08})` }}
            >
              {stage === 'transcribing' || stage === 'thinking' ? (
                <Loader2 className="w-9 h-9 animate-spin" />
              ) : stage === 'listening' || stage === 'speaking' ? (
                <Square className="w-7 h-7 fill-current" />
              ) : (
                <Mic className="w-9 h-9" />
              )}
            </span>
          </button>

          <h1 className="mt-2 font-display text-2xl font-semibold text-white tabular-nums">
            {stageHeading[stage]}
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-400 max-w-sm">
            {VOICES.find((v) => v.name === voiceName)?.character} · Conversations save automatically to your sidebar history.
          </p>
        </div>

        {/* Accessible text-to-voice input bar */}
        <form
          className="w-full max-w-xl flex items-center gap-2 rounded-2xl bg-[#101524] border border-slate-700/65 focus-within:border-indigo-500/70 p-2 pl-4 pb-safe"
          onSubmit={(e) => {
            e.preventDefault();
            if (!textFallback.trim() || stage !== 'idle') return;
            const text = textFallback;
            setTextFallback('');
            void runVoiceTurn(text);
          }}
        >
          <input
            type="text"
            value={textFallback}
            onChange={(e) => setTextFallback(e.target.value)}
            placeholder="Or type a message to receive a spoken reply…"
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!textFallback.trim() || stage !== 'idle'}
            aria-label="Send message to voice assistant"
            className="flex h-9 w-9 items-center justify-center rounded-xl gean-gradient text-white disabled:opacity-35 transition-opacity cursor-pointer shrink-0"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>
      </section>

      {/* Right Transcript Rail */}
      <aside className="h-[36vh] lg:h-full lg:w-[380px] xl:w-[420px] shrink-0 flex flex-col border-t lg:border-t-0 lg:border-l border-slate-800/80 bg-[#090D17]">
        <div className="px-5 h-12 flex items-center justify-between border-b border-slate-800/80 shrink-0">
          <span className="text-sm font-medium text-slate-100">
            Live transcript
          </span>
          <span className="text-xs text-slate-500 tabular-nums">
            {messages.length} {messages.length === 1 ? 'turn' : 'turns'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-xs text-slate-500 leading-relaxed">
                Start speaking or type a prompt. Every exchange appears here with instant audio replay.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span
                    className={
                      msg.role === 'user'
                        ? 'text-blue-400 font-medium'
                        : 'text-violet-300 font-medium'
                    }
                  >
                    {msg.role === 'user' ? 'You' : `GeanAI (${voiceName})`}
                  </span>
                  <span>{formatShortTime(msg.createdAt)}</span>
                </div>
                <p
                  className={`text-sm leading-relaxed ${
                    msg.error ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  {msg.content || '…'}
                </p>
                {msg.role === 'assistant' && msg.content && !msg.error && (
                  <button
                    type="button"
                    onClick={() => void speakReply(msg.content, voiceName)}
                    disabled={stage !== 'idle'}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-indigo-300 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>Replay audio</span>
                  </button>
                )}
              </div>
            ))
          )}
          <div ref={transcriptEndRef} />
        </div>
      </aside>
    </div>
  );
}
