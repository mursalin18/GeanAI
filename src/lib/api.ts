import type {
  AspectRatio,
  ChatMessage,
  ChatSession,
  ChatSummary,
  FileAttachment,
  GeneratedImageItem,
  StudySet,
  ThinkingDepth,
  TranslationRecord,
  VoiceName,
  WorkspaceMode,
} from '../types';

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Ignore non-JSON error body
  }
  return `Request failed (${res.status}). Please try again.`;
}

export async function fetchChats(
  query?: string,
  mode?: WorkspaceMode,
): Promise<ChatSummary[]> {
  const params = new URLSearchParams();
  if (query?.trim()) params.set('q', query.trim());
  if (mode) params.set('mode', mode);
  const qs = params.toString();
  const res = await fetch(`/api/chats${qs ? `?${qs}` : ''}`);
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { chats: ChatSummary[] };
  return data.chats;
}

export async function fetchChat(id: string): Promise<ChatSession> {
  const res = await fetch(`/api/chats/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { chat: ChatSession };
  return data.chat;
}

export async function createNewChat(
  mode: WorkspaceMode = 'chat',
  title?: string,
): Promise<ChatSession> {
  const res = await fetch('/api/chats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, title }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { chat: ChatSession };
  return data.chat;
}

export async function updateChat(
  id: string,
  patch: { title?: string; pinned?: boolean },
): Promise<ChatSummary> {
  const res = await fetch(`/api/chats/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { chat: ChatSummary };
  return data.chat;
}

export async function removeChat(id: string): Promise<void> {
  const res = await fetch(`/api/chats/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function removeAllChats(keepPinned = false): Promise<number> {
  const res = await fetch(`/api/chats?keepPinned=${String(keepPinned)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { removed: number };
  return data.removed;
}

export async function uploadFiles(files: File[]): Promise<FileAttachment[]> {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  const res = await fetch('/api/upload', {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { files: FileAttachment[] };
  return data.files;
}

export interface StreamChatCallbacks {
  onMeta?: (meta: {
    chatId: string;
    userMessage: ChatMessage;
    assistantMessageId: string;
  }) => void;
  onChunk?: (text: string) => void;
  onDone?: (done: {
    chatId: string;
    title: string;
    assistantMessage: ChatMessage;
  }) => void;
  onError?: (message: string) => void;
}

export async function streamChatMessage(
  payload: {
    chatId?: string;
    mode: WorkspaceMode;
    message: string;
    attachmentIds?: string[];
    thinkingDepth?: ThinkingDepth;
    codeTask?: string;
    truncateFromMessageId?: string;
  },
  callbacks: StreamChatCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    const errMsg = await parseError(res);
    callbacks.onError?.(errMsg);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;

    try {
      const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      if (eventName === 'meta') {
        callbacks.onMeta?.(
          parsed as {
            chatId: string;
            userMessage: ChatMessage;
            assistantMessageId: string;
          },
        );
      } else if (eventName === 'chunk') {
        callbacks.onChunk?.(String(parsed.text ?? ''));
      } else if (eventName === 'done') {
        callbacks.onDone?.(
          parsed as {
            chatId: string;
            title: string;
            assistantMessage: ChatMessage;
          },
        );
      } else if (eventName === 'error') {
        callbacks.onError?.(
          String(parsed.error ?? 'Unable to generate response.'),
        );
      }
    } catch {
      // Ignore malformed trailing frame
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIndex = buffer.indexOf('\n\n');
    while (sepIndex !== -1) {
      const block = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 2);
      if (block) processBlock(block);
      sepIndex = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) {
    processBlock(buffer.trim());
  }
}

export async function fetchGeneratedImages(): Promise<GeneratedImageItem[]> {
  const res = await fetch('/api/images');
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { images: GeneratedImageItem[] };
  return data.images;
}

export async function generateStudioImage(payload: {
  prompt: string;
  aspectRatio: AspectRatio;
  style: string;
  referenceFileId?: string;
}): Promise<GeneratedImageItem> {
  const res = await fetch('/api/images/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { image: GeneratedImageItem };
  return data.image;
}

export async function removeGeneratedImage(id: string): Promise<void> {
  const res = await fetch(`/api/images/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function transcribeAudioBlob(blob: Blob): Promise<string> {
  const formData = new FormData();
  const ext = blob.type.includes('mp4')
    ? 'mp4'
    : blob.type.includes('ogg')
      ? 'ogg'
      : blob.type.includes('wav')
        ? 'wav'
        : 'webm';
  formData.append('audio', blob, `recording.${ext}`);
  const res = await fetch('/api/voice/transcribe', {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { transcript: string };
  return data.transcript;
}

export async function synthesizeSpeech(
  text: string,
  voiceName: VoiceName = 'Kore',
  style?: string,
): Promise<Blob> {
  const res = await fetch('/api/voice/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voiceName, style }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.blob();
}

export async function fetchTranslations(): Promise<TranslationRecord[]> {
  const res = await fetch('/api/translations');
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { translations: TranslationRecord[] };
  return data.translations;
}

export async function requestTranslation(payload: {
  text: string;
  sourceLang: string;
  targetLang: string;
  tone: 'Natural' | 'Formal' | 'Casual' | 'Technical' | 'Literary';
}): Promise<TranslationRecord> {
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { translation: TranslationRecord };
  return data.translation;
}

export async function removeTranslation(id: string): Promise<void> {
  const res = await fetch(`/api/translations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export async function fetchStudySets(): Promise<StudySet[]> {
  const res = await fetch('/api/study');
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { studySets: StudySet[] };
  return data.studySets;
}

export async function generateStudySet(payload: {
  topic: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  attachmentIds?: string[];
  cardCount?: number;
  quizCount?: number;
}): Promise<StudySet> {
  const res = await fetch('/api/study/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { studySet: StudySet };
  return data.studySet;
}

export async function removeStudySet(id: string): Promise<void> {
  const res = await fetch(`/api/study/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(await parseError(res));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isSameDay = date.toDateString() === now.toDateString();
  if (isSameDay) return formatShortTime(iso);
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export interface ChatGroup {
  label: string;
  items: ChatSummary[];
}

export function groupChatsByDate(chats: ChatSummary[]): ChatGroup[] {
  const pinned: ChatSummary[] = [];
  const today: ChatSummary[] = [];
  const yesterday: ChatSummary[] = [];
  const week: ChatSummary[] = [];
  const earlier: ChatSummary[] = [];

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const dayMs = 86_400_000;

  for (const chat of chats) {
    if (chat.pinned) {
      pinned.push(chat);
      continue;
    }
    const ts = new Date(chat.updatedAt).getTime();
    if (ts >= startOfToday) {
      today.push(chat);
    } else if (ts >= startOfToday - dayMs) {
      yesterday.push(chat);
    } else if (ts >= startOfToday - dayMs * 7) {
      week.push(chat);
    } else {
      earlier.push(chat);
    }
  }

  return [
    { label: 'Pinned', items: pinned },
    { label: 'Today', items: today },
    { label: 'Yesterday', items: yesterday },
    { label: 'Previous 7 days', items: week },
    { label: 'Earlier', items: earlier },
  ].filter((g) => g.items.length > 0);
}

export interface ExtractedCodeBlock {
  id: string;
  language: string;
  code: string;
  lines: number;
}

export function extractCodeBlocks(markdown: string): ExtractedCodeBlock[] {
  const blocks: ExtractedCodeBlock[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null = regex.exec(markdown);
  let index = 0;
  while (match) {
    const lang = (match[1] || 'text').toLowerCase();
    const code = match[2].replace(/\n$/, '');
    blocks.push({
      id: `block-${index++}`,
      language: lang,
      code,
      lines: code ? code.split('\n').length : 0,
    });
    match = regex.exec(markdown);
  }
  return blocks;
}

export function sanitizeHref(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/api/files/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (
      url.protocol === 'http:' ||
      url.protocol === 'https:' ||
      url.protocol === 'mailto:'
    ) {
      return url.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function extensionForLanguage(lang: string): string {
  const map: Record<string, string> = {
    typescript: 'ts',
    ts: 'ts',
    tsx: 'tsx',
    javascript: 'js',
    js: 'js',
    jsx: 'jsx',
    python: 'py',
    py: 'py',
    html: 'html',
    css: 'css',
    scss: 'scss',
    json: 'json',
    sql: 'sql',
    bash: 'sh',
    sh: 'sh',
    shell: 'sh',
    go: 'go',
    rust: 'rs',
    rs: 'rs',
    java: 'java',
    cpp: 'cpp',
    c: 'c',
    csharp: 'cs',
    cs: 'cs',
    php: 'php',
    ruby: 'rb',
    swift: 'swift',
    kotlin: 'kt',
    yaml: 'yml',
    yml: 'yml',
    markdown: 'md',
    md: 'md',
    svg: 'svg',
  };
  return map[lang.toLowerCase()] ?? 'txt';
}
