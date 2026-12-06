import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  FileAudio,
  FileCode,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Pencil,
  RotateCcw,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  FileAttachment,
  ThinkingDepth,
  VoiceName,
  WorkspaceMode,
} from '../types';
import {
  extensionForLanguage,
  extractCodeBlocks,
  formatFileSize,
  formatShortTime,
  streamChatMessage,
  synthesizeSpeech,
  transcribeAudioBlob,
  uploadFiles,
} from '../lib/api';
import { BrandMark } from './BrandMark';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatWorkspaceProps {
  mode: 'chat' | 'code' | 'study';
  chatId: string | null;
  messages: ChatMessage[];
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onChatResolved: (chatId: string, title?: string) => void;
  onRefreshHistory: () => Promise<void>;
  onSwitchMode: (mode: WorkspaceMode) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  initialAttachment?: FileAttachment | null;
  onConsumeInitialAttachment?: () => void;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  voiceName: VoiceName;
}

const CHAT_STARTERS = [
  {
    title: 'Draft a product strategy memo',
    subtitle: 'Structure goals, risks, and Q3 milestones for a SaaS launch',
    prompt:
      'Write a crisp one-page product strategy memo for launching a mobile AI note-taking app, including positioning, target users, key risks, and 90-day milestones.',
  },
  {
    title: 'Explain quantum tunneling clearly',
    subtitle: 'Intuition first, followed by a real-world electronics example',
    prompt:
      'Explain quantum tunneling clearly with everyday intuition first, then connect it to how modern flash memory works.',
  },
  {
    title: 'Compare cloud database choices',
    subtitle: 'PostgreSQL vs Redis vs document stores in a clean table',
    prompt:
      'Compare PostgreSQL, document databases, and Redis across consistency, scaling, query flexibility, and ideal workloads in a structured markdown table.',
  },
  {
    title: 'Plan a focused 7-day learning sprint',
    subtitle: 'Daily schedule, practical milestones, and review checkpoints',
    prompt:
      'Design a realistic 7-day learning sprint to go from intermediate JavaScript to shipping a full-stack TypeScript web service.',
  },
];

const CODE_STARTERS = [
  {
    title: 'Build a rate-limiter middleware',
    subtitle: 'TypeScript sliding-window limiter for Express APIs',
    prompt:
      'Write a clean, memory-safe TypeScript sliding-window rate limiter middleware for Express with configurable window size, request limit, and retry headers.',
  },
  {
    title: 'Design a responsive pricing grid',
    subtitle: 'Self-contained HTML & CSS previewable right inside chat',
    prompt:
      'Create a sleek, dark-themed, responsive 3-tier pricing section in a single self-contained HTML file using modern CSS Grid and subtle cobalt-violet accents.',
  },
  {
    title: 'Optimize a slow SQL query',
    subtitle: 'Indexing strategy, CTE structure, and EXPLAIN analysis',
    prompt:
      'Show how to diagnose and optimize a slow PostgreSQL query joining orders, customers, and line_items over 50M rows using composite indexes and keyset pagination.',
  },
  {
    title: 'Write unit tests for async retries',
    subtitle: 'Exponential backoff utility with edge-case coverage',
    prompt:
      'Implement a reusable async retry utility with exponential backoff and jitter in TypeScript, plus a thorough test suite covering retries, abort signals, and non-retryable errors.',
  },
];

const CODE_TASKS = [
  { id: '', label: 'General' },
  { id: 'Debugging and root-cause analysis', label: 'Debug' },
  { id: 'Clean refactoring and performance', label: 'Refactor' },
  { id: 'Step-by-step code explanation', label: 'Explain' },
  { id: 'Comprehensive unit and integration tests', label: 'Tests' },
  { id: 'Security and code review', label: 'Review' },
];

const DEPTH_OPTIONS: Array<{ value: ThinkingDepth; label: string }> = [
  { value: 'low', label: 'Fast' },
  { value: 'medium', label: 'Balanced' },
  { value: 'high', label: 'Deep' },
];

export function ChatWorkspace({
  mode,
  chatId,
  messages,
  onMessagesChange,
  onChatResolved,
  onRefreshHistory,
  onSwitchMode,
  onNotify,
  initialAttachment,
  onConsumeInitialAttachment,
  initialPrompt,
  onConsumeInitialPrompt,
  voiceName,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [thinkingDepth, setThinkingDepth] = useState<ThinkingDepth>('medium');
  const [codeTask, setCodeTask] = useState('');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [selectedSnippetIdx, setSelectedSnippetIdx] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Apply handoff attachments/prompts (e.g. from Image Studio or Study Assistant)
  useEffect(() => {
    if (initialAttachment) {
      setAttachments((prev) =>
        prev.some((a) => a.id === initialAttachment.id)
          ? prev
          : [...prev, initialAttachment].slice(0, 4),
      );
      onConsumeInitialAttachment?.();
    }
  }, [initialAttachment, onConsumeInitialAttachment]);

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      onConsumeInitialPrompt?.();
      setTimeout(() => textareaRef.current?.focus(), 60);
    }
  }, [initialPrompt, onConsumeInitialPrompt]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  // Auto-scroll while messages stream or append
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({
      behavior: streaming ? 'auto' : 'smooth',
    });
  }, [messages, streaming]);

  // Cleanup audio & streams on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  // All extracted code blocks across assistant messages (for Coding Canvas drawer)
  const allSnippets = useMemo(() => {
    const items: Array<{
      language: string;
      code: string;
      lines: number;
      messageId: string;
    }> = [];
    for (const msg of messages) {
      if (msg.role !== 'assistant') continue;
      for (const block of extractCodeBlocks(msg.content)) {
        items.push({ ...block, messageId: msg.id });
      }
    }
    return items;
  }, [messages]);

  useEffect(() => {
    if (allSnippets.length > 0 && selectedSnippetIdx >= allSnippets.length) {
      setSelectedSnippetIdx(allSnippets.length - 1);
    }
  }, [allSnippets.length, selectedSnippetIdx]);

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      const remaining = Math.max(0, 4 - attachments.length);
      if (remaining === 0) {
        onNotify('You can attach up to 4 files per message.', 'info');
        return;
      }
      const batch = files.slice(0, remaining);
      setUploading(true);
      try {
        const uploaded = await uploadFiles(batch);
        setAttachments((prev) => [...prev, ...uploaded].slice(0, 4));
      } catch (error) {
        onNotify(
          error instanceof Error ? error.message : 'File upload failed.',
          'error',
        );
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [attachments.length, onNotify],
  );

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleFilesSelected(e.dataTransfer.files);
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setStreamingMsgId(null);
  };

  const sendMessage = useCallback(
    async (opts?: {
      overrideText?: string;
      overrideAttachments?: FileAttachment[];
      truncateFromMessageId?: string;
    }) => {
      const textToSend = (opts?.overrideText ?? input).trim();
      const filesToSend = opts?.overrideAttachments ?? attachments;
      if (!textToSend && filesToSend.length === 0) return;
      if (streaming) return;

      const tempUserId = `temp-user-${Date.now()}`;
      const tempAssistantId = `temp-asst-${Date.now()}`;

      const optimisticUser: ChatMessage = {
        id: tempUserId,
        role: 'user',
        content: textToSend,
        attachments: filesToSend.length > 0 ? filesToSend : undefined,
        createdAt: new Date().toISOString(),
        mode,
        thinkingDepth,
      };
      const optimisticAssistant: ChatMessage = {
        id: tempAssistantId,
        role: 'assistant',
        content: '',
        createdAt: new Date().toISOString(),
        mode,
        thinkingDepth,
      };

      onMessagesChange((prev) => {
        const base = opts?.truncateFromMessageId
          ? prev.slice(
              0,
              Math.max(
                0,
                prev.findIndex((m) => m.id === opts.truncateFromMessageId),
              ),
            )
          : prev;
        return [...base, optimisticUser, optimisticAssistant];
      });

      if (!opts?.overrideText) {
        setInput('');
        setAttachments([]);
      }
      setStreaming(true);
      setStreamingMsgId(tempAssistantId);

      const controller = new AbortController();
      abortRef.current = controller;
      let resolvedAssistantId = tempAssistantId;

      try {
        await streamChatMessage(
          {
            chatId: chatId ?? undefined,
            mode,
            message: textToSend,
            attachmentIds: filesToSend.map((f) => f.id),
            thinkingDepth,
            codeTask: mode === 'code' && codeTask ? codeTask : undefined,
            truncateFromMessageId: opts?.truncateFromMessageId,
          },
          {
            onMeta: (meta) => {
              resolvedAssistantId = meta.assistantMessageId;
              setStreamingMsgId(meta.assistantMessageId);
              onChatResolved(meta.chatId);
              onMessagesChange((prev) =>
                prev.map((m) => {
                  if (m.id === tempUserId) return meta.userMessage;
                  if (m.id === tempAssistantId) {
                    return { ...m, id: meta.assistantMessageId };
                  }
                  return m;
                }),
              );
            },
            onChunk: (chunkText) => {
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === resolvedAssistantId
                    ? { ...m, content: m.content + chunkText }
                    : m,
                ),
              );
            },
            onDone: (done) => {
              onChatResolved(done.chatId, done.title);
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === resolvedAssistantId ? done.assistantMessage : m,
                ),
              );
              void onRefreshHistory();
            },
            onError: (errMsg) => {
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === resolvedAssistantId
                    ? {
                        ...m,
                        content: m.content
                          ? `${m.content}\n\n*${errMsg}*`
                          : errMsg,
                        error: !m.content,
                      }
                    : m,
                ),
              );
              onNotify(errMsg, 'error');
            },
          },
          controller.signal,
        );
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError') {
          const message =
            error instanceof Error
              ? error.message
              : 'Network connection interrupted.';
          onMessagesChange((prev) =>
            prev.map((m) =>
              m.id === resolvedAssistantId
                ? { ...m, content: m.content || message, error: !m.content }
                : m,
            ),
          );
          onNotify(message, 'error');
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setStreamingMsgId(null);
      }
    },
    [
      attachments,
      chatId,
      codeTask,
      input,
      mode,
      onChatResolved,
      onMessagesChange,
      onNotify,
      onRefreshHistory,
      streaming,
      thinkingDepth,
    ],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify('Unable to access clipboard.', 'error');
    }
  };

  const handleRegenerate = (assistantIdx: number) => {
    if (streaming) return;
    const prevUser = [...messages.slice(0, assistantIdx)]
      .reverse()
      .find((m) => m.role === 'user');
    if (!prevUser) return;
    void sendMessage({
      overrideText: prevUser.content,
      overrideAttachments: prevUser.attachments ?? [],
      truncateFromMessageId: prevUser.id,
    });
  };

  const handleToggleSpeak = async (msg: ChatMessage) => {
    if (speakingMsgId === msg.id) {
      audioRef.current?.pause();
      audioRef.current = null;
      setSpeakingMsgId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
      setSpeakingMsgId(null);
    }
    setLoadingAudioId(msg.id);
    try {
      const wavBlob = await synthesizeSpeech(msg.content, voiceName);
      const url = URL.createObjectURL(wavBlob);
      const audio = new Audio(url);
      audioRef.current = audio;
      setSpeakingMsgId(msg.id);
      audio.onended = () => {
        setSpeakingMsgId(null);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setSpeakingMsgId(null);
        URL.revokeObjectURL(url);
        onNotify('Unable to play synthesized speech.', 'error');
      };
      await audio.play();
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Speech synthesis failed.',
        'error',
      );
    } finally {
      setLoadingAudioId(null);
    }
  };

  const toggleDictation = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNotify('Microphone access is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const audioBlob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (audioBlob.size < 400) return;
        setTranscribing(true);
        try {
          const transcript = await transcribeAudioBlob(audioBlob);
          if (transcript) {
            setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
            textareaRef.current?.focus();
          }
        } catch (err) {
          onNotify(
            err instanceof Error ? err.message : 'Transcription failed.',
            'error',
          );
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      onNotify(
        'Microphone permission was denied. Allow access to dictate by voice.',
        'error',
      );
    }
  };

  const isEmpty = messages.length === 0;
  const starters = mode === 'code' ? CODE_STARTERS : CHAT_STARTERS;

  const attachmentIcon = (kind: FileAttachment['kind']) => {
    if (kind === 'image') return ImageIcon;
    if (kind === 'audio') return FileAudio;
    if (kind === 'text') return FileCode;
    return FileText;
  };

  const composerElement = (
    <div className="w-full max-w-3xl mx-auto">
      {mode === 'code' && (
        <div className="mb-2.5 flex items-center gap-1 overflow-x-auto pb-1">
          {CODE_TASKS.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setCodeTask(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                codeTask === t.id
                  ? 'bg-[#1A2238] text-white border border-indigo-500/50'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <div className="rounded-2xl bg-[#101524] border border-slate-700/65 focus-within:border-indigo-500/70 transition-colors shadow-xl shadow-black/40">
        {/* Pending attachment strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3.5 pt-3">
            {attachments.map((file) => {
              const Icon = attachmentIcon(file.kind);
              return (
                <div
                  key={file.id}
                  className="group relative flex items-center gap-2.5 rounded-xl bg-[#161E31] border border-slate-700/70 pr-2 pl-2 py-1.5 max-w-[220px]"
                >
                  {file.kind === 'image' ? (
                    <img
                      src={file.url}
                      alt={file.name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-lg object-cover shrink-0 bg-slate-900"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-[#0C111E] flex items-center justify-center text-indigo-400 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-100 truncate">
                      {file.name}
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      {formatFileSize(file.size)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) =>
                        prev.filter((item) => item.id !== file.id),
                      )
                    }
                    aria-label={`Remove ${file.name}`}
                    className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-700/70 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            mode === 'code'
              ? 'Paste code, ask to debug, or describe what to build…'
              : mode === 'study'
                ? 'Ask a follow-up question or upload lecture notes…'
                : 'Message GeanAI or drop files here…'
          }
          aria-label="Message input"
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none max-h-[200px]"
        />

        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,application/pdf,audio/*,.txt,.md,.csv,.json,.xml,.yaml,.yml,.js,.jsx,.ts,.tsx,.py,.go,.rs,.java,.c,.cpp,.cs,.sql,.html,.css,.sh,.log"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void handleFilesSelected(e.target.files);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || streaming}
              aria-label="Upload file"
              title="Attach image, PDF, audio, or code file"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
              ) : (
                <Paperclip className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void toggleDictation()}
              disabled={transcribing || streaming}
              aria-label={recording ? 'Stop dictation' : 'Dictate by voice'}
              title={recording ? 'Stop recording' : 'Voice dictation'}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                recording
                  ? 'px-2.5 bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  : 'w-9 text-slate-400 hover:text-white hover:bg-slate-800/80'
              }`}
            >
              {transcribing ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
              ) : recording ? (
                <>
                  <Square className="w-3 h-3 fill-current" />
                  <span className="text-xs font-medium whitespace-nowrap">
                    Stop
                  </span>
                </>
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            {/* Reasoning depth segmented selector */}
            <div
              className="hidden sm:flex items-center gap-0.5 ml-1 p-0.5 rounded-lg bg-[#0A0E19] border border-slate-800/90"
              role="group"
              aria-label="Response depth"
            >
              {DEPTH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setThinkingDepth(opt.value)}
                  className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    thinkingDepth === opt.value
                      ? 'bg-[#182138] text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mode === 'code' && allSnippets.length > 0 && (
              <button
                type="button"
                onClick={() => setCodeDrawerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-700/80 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
              >
                <Code2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>Code ({allSnippets.length})</span>
              </button>
            )}

            {streaming ? (
              <button
                type="button"
                onClick={stopStreaming}
                aria-label="Stop generating"
                className="flex h-9 px-3.5 items-center justify-center gap-1.5 rounded-xl bg-slate-200 text-slate-950 text-xs font-semibold hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void sendMessage()}
                disabled={
                  (!input.trim() && attachments.length === 0) ||
                  uploading ||
                  transcribing
                }
                aria-label="Send message"
                className="flex h-9 w-9 items-center justify-center rounded-xl gean-gradient gean-gradient-hover text-white disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-slate-500">
        GeanAI can make mistakes. Verify critical facts, code, and legal or medical advice.
      </p>
    </div>
  );

  const activeSnippet = allSnippets[selectedSnippetIdx];

  return (
    <div
      className="relative flex flex-1 min-h-0 overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Drag-and-drop overlay */}
      {dragging && (
        <div
          className="absolute inset-3 z-30 flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-indigo-400/80 bg-[#0B0F19]/92 backdrop-blur-sm pointer-events-none"
          aria-hidden="true"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl gean-gradient text-white">
            <Upload className="w-5 h-5" />
          </div>
          <p className="font-display text-lg font-semibold text-white">
            Drop files to attach
          </p>
          <p className="text-xs text-slate-400">
            Images, PDF, audio, CSV, JSON, Markdown, or source code · Max 10 MB
          </p>
        </div>
      )}

      {/* Main message viewport */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        {isEmpty ? (
          <div className="flex-1 overflow-y-auto gean-aurora px-4 sm:px-6 flex flex-col justify-center py-8">
            <div className="w-full max-w-3xl mx-auto">
              <div className="flex flex-col items-center text-center mb-8">
                <BrandMark size={46} className="mb-5 shadow-lg shadow-indigo-950/70 rounded-xl" />
                <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white max-w-xl">
                  {mode === 'code' ? (
                    <>
                      Write, debug, and ship{' '}
                      <span className="gean-gradient-text">faster.</span>
                    </>
                  ) : mode === 'study' ? (
                    <>
                      Ask anything about your{' '}
                      <span className="gean-gradient-text">studies.</span>
                    </>
                  ) : (
                    <>
                      What can we create{' '}
                      <span className="gean-gradient-text">today?</span>
                    </>
                  )}
                </h1>
                <p className="mt-2.5 text-sm sm:text-[15px] text-slate-400 max-w-lg leading-relaxed">
                  {mode === 'code'
                    ? 'Inspect repositories, preview HTML snippets, generate tests, and optimize performance in one place.'
                    : mode === 'study'
                      ? 'Attach lecture PDFs, diagrams, or class notes for step-by-step tutoring and guided review.'
                      : 'Chat, speak by voice, generate imagery, write code, translate languages, and analyze uploaded files.'}
                </p>
              </div>

              {composerElement}

              {/* Starter prompts */}
              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {starters.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void sendMessage({ overrideText: item.prompt })}
                    className="group text-left rounded-xl bg-[#0D121F] hover:bg-[#131A2C] border border-slate-800/90 hover:border-indigo-500/40 px-4 py-3.5 transition-colors cursor-pointer"
                  >
                    <div className="text-[13.5px] font-medium text-slate-100 group-hover:text-white leading-snug">
                      {item.title}
                    </div>
                    <div className="mt-1 text-xs text-slate-400 leading-relaxed line-clamp-2">
                      {item.subtitle}
                    </div>
                  </button>
                ))}
              </div>

              {/* Clean quiet mode shortcuts on Chat empty screen */}
              {mode === 'chat' && (
                <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => onSwitchMode('voice')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Open Voice Assistant
                  </button>
                  <span aria-hidden="true" className="text-slate-700">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onSwitchMode('image')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Create an image
                  </button>
                  <span aria-hidden="true" className="text-slate-700">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onSwitchMode('translate')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Translate text
                  </button>
                  <span aria-hidden="true" className="text-slate-700">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onSwitchMode('study')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Build flashcards & quiz
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
              <div className="w-full max-w-3xl mx-auto space-y-7">
                {messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const isStreamingThis = streaming && msg.id === streamingMsgId;
                  const isEditing = editingMsgId === msg.id;

                  return (
                    <article
                      key={msg.id}
                      className={`group flex flex-col ${
                        isUser ? 'items-end' : 'items-start'
                      }`}
                    >
                      {isUser ? (
                        <div className="max-w-[88%] sm:max-w-[78%] flex flex-col items-end">
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="mb-2 flex flex-wrap justify-end gap-2">
                              {msg.attachments.map((file) => {
                                const Icon = attachmentIcon(file.kind);
                                return file.kind === 'image' ? (
                                  <button
                                    key={file.id}
                                    type="button"
                                    onClick={() => setLightboxUrl(file.url)}
                                    className="overflow-hidden rounded-xl border border-slate-700/70 hover:border-indigo-400/70 transition-colors cursor-pointer"
                                  >
                                    <img
                                      src={file.url}
                                      alt={file.name}
                                      referrerPolicy="no-referrer"
                                      className="max-h-48 max-w-[240px] object-cover bg-slate-900"
                                    />
                                  </button>
                                ) : (
                                  <a
                                    key={file.id}
                                    href={file.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center gap-2 rounded-xl bg-[#131A2C] border border-slate-700/70 px-3 py-2 text-xs text-slate-200 hover:border-indigo-500/60 transition-colors"
                                  >
                                    <Icon className="w-4 h-4 text-indigo-400 shrink-0" />
                                    <span className="truncate max-w-[160px]">
                                      {file.name}
                                    </span>
                                    <span className="text-slate-500 tabular-nums">
                                      {formatFileSize(file.size)}
                                    </span>
                                  </a>
                                );
                              })}
                            </div>
                          )}

                          {isEditing ? (
                            <div className="w-full min-w-[260px] sm:min-w-[420px] rounded-2xl bg-[#141B2E] border border-indigo-500/60 p-3">
                              <textarea
                                value={editingText}
                                onChange={(e) => setEditingText(e.target.value)}
                                rows={3}
                                autoFocus
                                className="w-full resize-none bg-transparent text-sm text-white focus:outline-none leading-relaxed"
                              />
                              <div className="mt-2 flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgId(null)}
                                  className="px-3 py-1.5 text-xs rounded-lg text-slate-300 hover:bg-slate-800 transition-colors"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = editingText.trim();
                                    setEditingMsgId(null);
                                    if (updated) {
                                      void sendMessage({
                                        overrideText: updated,
                                        overrideAttachments: msg.attachments ?? [],
                                        truncateFromMessageId: msg.id,
                                      });
                                    }
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium rounded-lg gean-gradient text-white"
                                >
                                  Update & send
                                </button>
                              </div>
                            </div>
                          ) : (
                            msg.content && (
                              <div className="rounded-2xl rounded-br-md bg-[#19223A] border border-indigo-500/20 px-4 py-3 text-[15px] leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
                                {msg.content}
                              </div>
                            )
                          )}

                          {!isEditing && !streaming && (
                            <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity tabular-nums">
                              <span>{formatShortTime(msg.createdAt)}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingText(msg.content);
                                }}
                                aria-label="Edit message"
                                className="p-1 rounded hover:bg-slate-800 hover:text-slate-200 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCopyMessage(msg)}
                                aria-label="Copy message"
                                className="p-1 rounded hover:bg-slate-800 hover:text-slate-200 transition-colors"
                              >
                                {copiedId === msg.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="w-full flex items-start gap-3.5">
                          <div className="mt-1 shrink-0">
                            <BrandMark size={26} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex items-center gap-2 text-xs text-slate-400">
                              <span className="font-medium text-slate-200">
                                GeanAI
                              </span>
                              <span aria-hidden="true" className="text-slate-600">
                                ·
                              </span>
                              <span className="tabular-nums">
                                {formatShortTime(msg.createdAt)}
                              </span>
                            </div>

                            {msg.error ? (
                              <div className="rounded-xl border border-rose-500/35 bg-rose-950/25 px-4 py-3 text-sm text-rose-200 leading-relaxed">
                                {msg.content}
                              </div>
                            ) : isStreamingThis && !msg.content ? (
                              <div className="flex items-center gap-2 py-2 text-sm text-slate-400">
                                <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                                <span>Thinking…</span>
                              </div>
                            ) : (
                              <MarkdownRenderer
                                content={msg.content}
                                streaming={isStreamingThis}
                              />
                            )}

                            {!isStreamingThis && msg.content && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-1 text-slate-400">
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(msg)}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs hover:bg-slate-800/80 hover:text-slate-100 transition-colors cursor-pointer"
                                >
                                  {copiedId === msg.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-300">
                                        Copied
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                                {!msg.error && (
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleSpeak(msg)}
                                    disabled={loadingAudioId === msg.id}
                                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs hover:bg-slate-800/80 hover:text-slate-100 transition-colors cursor-pointer"
                                  >
                                    {loadingAudioId === msg.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                                    ) : speakingMsgId === msg.id ? (
                                      <VolumeX className="w-3.5 h-3.5 text-indigo-400" />
                                    ) : (
                                      <Volume2 className="w-3.5 h-3.5" />
                                    )}
                                    <span>
                                      {speakingMsgId === msg.id
                                        ? 'Stop audio'
                                        : 'Read aloud'}
                                    </span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRegenerate(idx)}
                                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs hover:bg-slate-800/80 hover:text-slate-100 transition-colors cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Regenerate</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
                <div ref={scrollEndRef} />
              </div>
            </div>

            <div className="shrink-0 px-4 sm:px-6 pt-2 pb-safe bg-gradient-to-t from-[#07090F] via-[#07090F]/95 to-transparent">
              {composerElement}
            </div>
          </>
        )}
      </div>

      {/* Coding Assistant Side Drawer (extracted code blocks) */}
      {mode === 'code' && codeDrawerOpen && allSnippets.length > 0 && activeSnippet && (
        <aside className="fixed inset-0 z-30 xl:static xl:z-auto xl:w-[440px] shrink-0 flex flex-col bg-[#090D18] border-l border-slate-800/90">
          <div className="flex items-center justify-between gap-2 px-4 h-13 border-b border-slate-800/90 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Code2 className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="text-sm font-medium text-white truncate">
                Extracted Snippets
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                ({allSnippets.length})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCodeDrawerOpen(false)}
              aria-label="Close code panel"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto px-3 py-2 border-b border-slate-800/80 shrink-0">
            {allSnippets.map((snip, i) => (
              <button
                key={`${snip.messageId}-${i}`}
                type="button"
                onClick={() => setSelectedSnippetIdx(i)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  i === selectedSnippetIdx
                    ? 'bg-[#1A233B] text-white'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                {i + 1}. {snip.language}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between px-4 py-2 bg-[#0D1322] border-b border-slate-800/70 text-xs text-slate-400 shrink-0">
            <span className="font-mono tabular-nums">
              {activeSnippet.language} · {activeSnippet.lines} lines
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const ext = extensionForLanguage(activeSnippet.language);
                  const blob = new Blob([activeSnippet.code], {
                    type: 'text/plain;charset=utf-8',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `snippet-${selectedSnippetIdx + 1}.${ext}`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-800 text-slate-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(activeSnippet.code);
                    onNotify('Code copied to clipboard.', 'success');
                  } catch {
                    onNotify('Could not copy code.', 'error');
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-800 text-slate-200 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
            </div>
          </div>

          <pre className="flex-1 overflow-auto p-4 text-[12.5px] leading-6 font-mono text-slate-200">
            <code>{activeSnippet.code}</code>
          </pre>
        </aside>
      )}

      {/* Image attachment lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2 rounded-lg bg-slate-900/90 text-slate-200 hover:text-white border border-slate-700/80"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Uploaded attachment preview"
            referrerPolicy="no-referrer"
            className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
