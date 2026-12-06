import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  AspectRatio,
  ChatMessage,
  ChatSession,
  ChatSummary,
  FileAttachment,
  GeneratedImageItem,
  StudySet,
  TranslationRecord,
  WorkspaceMode,
} from '../src/types.ts';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DATA_ROOT = path.resolve(process.cwd(), '.data');
export const UPLOADS_DIR = path.resolve(DATA_ROOT, 'uploads');
export const GENERATED_DIR = path.resolve(DATA_ROOT, 'generated');
const STORE_PATH = path.resolve(DATA_ROOT, 'store.json');

export interface StoredFileRecord extends FileAttachment {
  storageName: string;
  bucket: 'uploads' | 'generated';
}

interface PersistedData {
  chats: ChatSession[];
  files: Record<string, StoredFileRecord>;
  images: GeneratedImageItem[];
  translations: TranslationRecord[];
  studySets: StudySet[];
}

const EMPTY_STORE: PersistedData = {
  chats: [],
  files: {},
  images: [],
  translations: [],
  studySets: [],
};

let cache: PersistedData | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function isValidUuid(id: string): boolean {
  return UUID_PATTERN.test(id);
}

export function ensureDirectoriesSync(): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
}

export function resolveSafeFilePath(
  bucket: 'uploads' | 'generated',
  storageName: string,
): string {
  const baseDir = bucket === 'uploads' ? UPLOADS_DIR : GENERATED_DIR;
  if (
    !storageName ||
    storageName.includes('/') ||
    storageName.includes('\\') ||
    storageName.includes('..')
  ) {
    throw new Error('Invalid file path');
  }
  const resolved = path.resolve(baseDir, storageName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Path escapes storage directory');
  }
  return resolved;
}

function loadStore(): PersistedData {
  if (cache) return cache;
  ensureDirectoriesSync();
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      cache = {
        chats: Array.isArray(parsed.chats) ? parsed.chats : [],
        files:
          parsed.files && typeof parsed.files === 'object' ? parsed.files : {},
        images: Array.isArray(parsed.images) ? parsed.images : [],
        translations: Array.isArray(parsed.translations)
          ? parsed.translations
          : [],
        studySets: Array.isArray(parsed.studySets) ? parsed.studySets : [],
      };
      return cache;
    }
  } catch (error) {
    console.warn('Resetting unreadable local store file:', error);
  }
  cache = structuredClone(EMPTY_STORE);
  return cache;
}

async function persistStore(data: PersistedData): Promise<void> {
  const snapshot = JSON.stringify(data, null, 2);
  writeQueue = writeQueue.then(async () => {
    ensureDirectoriesSync();
    const tempPath = path.resolve(
      DATA_ROOT,
      `store.${crypto.randomUUID()}.tmp`,
    );
    await fsp.writeFile(tempPath, snapshot, 'utf8');
    await fsp.rename(tempPath, STORE_PATH);
  });
  await writeQueue;
}

function toSummary(chat: ChatSession): ChatSummary {
  const lastMsg = chat.messages[chat.messages.length - 1];
  const previewSource = lastMsg?.content?.replace(/\s+/g, ' ').trim() ?? '';
  return {
    id: chat.id,
    title: chat.title,
    mode: chat.mode,
    pinned: chat.pinned,
    messageCount: chat.messages.length,
    preview:
      previewSource.length > 96
        ? `${previewSource.slice(0, 96)}…`
        : previewSource,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
  };
}

export function listChats(query?: string, mode?: WorkspaceMode): ChatSummary[] {
  const store = loadStore();
  const q = query?.trim().toLowerCase() ?? '';
  return store.chats
    .filter((c) => {
      if (mode && c.mode !== mode) return false;
      if (!q) return true;
      if (c.title.toLowerCase().includes(q)) return true;
      return c.messages.some((m) => m.content.toLowerCase().includes(q));
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .map(toSummary);
}

export function getChat(id: string): ChatSession | null {
  if (!isValidUuid(id)) return null;
  const store = loadStore();
  return store.chats.find((c) => c.id === id) ?? null;
}

export async function createChat(
  mode: WorkspaceMode = 'chat',
  title = 'New conversation',
): Promise<ChatSession> {
  const store = loadStore();
  const now = new Date().toISOString();
  const chat: ChatSession = {
    id: crypto.randomUUID(),
    title: title.trim() || 'New conversation',
    mode,
    pinned: false,
    messageCount: 0,
    preview: '',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  store.chats.unshift(chat);
  await persistStore(store);
  return chat;
}

export async function updateChatMeta(
  id: string,
  patch: { title?: string; pinned?: boolean },
): Promise<ChatSummary | null> {
  if (!isValidUuid(id)) return null;
  const store = loadStore();
  const chat = store.chats.find((c) => c.id === id);
  if (!chat) return null;
  if (typeof patch.title === 'string' && patch.title.trim()) {
    chat.title = patch.title.trim().slice(0, 120);
  }
  if (typeof patch.pinned === 'boolean') {
    chat.pinned = patch.pinned;
  }
  chat.updatedAt = new Date().toISOString();
  await persistStore(store);
  return toSummary(chat);
}

export async function appendChatMessages(
  id: string,
  newMessages: ChatMessage[],
  opts?: { titleIfDefault?: string; truncateFromMessageId?: string },
): Promise<ChatSession | null> {
  if (!isValidUuid(id)) return null;
  const store = loadStore();
  const chat = store.chats.find((c) => c.id === id);
  if (!chat) return null;

  if (opts?.truncateFromMessageId) {
    const idx = chat.messages.findIndex(
      (m) => m.id === opts.truncateFromMessageId,
    );
    if (idx !== -1) {
      chat.messages = chat.messages.slice(0, idx);
    }
  }

  chat.messages.push(...newMessages);
  if (
    opts?.titleIfDefault &&
    (chat.title === 'New conversation' || chat.messages.length <= 2)
  ) {
    chat.title = opts.titleIfDefault.trim().slice(0, 80);
  }
  const now = new Date().toISOString();
  chat.updatedAt = now;
  const summary = toSummary(chat);
  chat.messageCount = summary.messageCount;
  chat.preview = summary.preview;
  await persistStore(store);
  return chat;
}

export async function deleteChat(id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  const store = loadStore();
  const before = store.chats.length;
  store.chats = store.chats.filter((c) => c.id !== id);
  if (store.chats.length === before) return false;
  await persistStore(store);
  return true;
}

export async function clearAllChats(keepPinned = false): Promise<number> {
  const store = loadStore();
  const before = store.chats.length;
  store.chats = keepPinned ? store.chats.filter((c) => c.pinned) : [];
  const removed = before - store.chats.length;
  await persistStore(store);
  return removed;
}

export async function saveUploadedFile(params: {
  originalName: string;
  mimeType: string;
  extension: string;
  kind: FileAttachment['kind'];
  buffer: Buffer;
  bucket?: 'uploads' | 'generated';
}): Promise<StoredFileRecord> {
  const store = loadStore();
  const id = crypto.randomUUID();
  const bucket = params.bucket ?? 'uploads';
  const cleanExt = params.extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const storageName = `${id}.${cleanExt}`;
  const fullPath = resolveSafeFilePath(bucket, storageName);
  ensureDirectoriesSync();
  await fsp.writeFile(fullPath, params.buffer);

  const safeDisplayName = path
    .basename(params.originalName || `file.${cleanExt}`)
    .replace(/[\r\n\0]/g, '')
    .slice(0, 140);

  const record: StoredFileRecord = {
    id,
    name: safeDisplayName,
    mimeType: params.mimeType,
    size: params.buffer.length,
    url: `/api/files/${id}`,
    kind: params.kind,
    createdAt: new Date().toISOString(),
    storageName,
    bucket,
  };
  store.files[id] = record;
  await persistStore(store);
  return record;
}

export function getStoredFile(id: string): StoredFileRecord | null {
  if (!isValidUuid(id)) return null;
  const store = loadStore();
  return store.files[id] ?? null;
}

export async function readStoredFileBuffer(
  record: StoredFileRecord,
): Promise<Buffer> {
  const fullPath = resolveSafeFilePath(record.bucket, record.storageName);
  return fsp.readFile(fullPath);
}

export function toPublicAttachment(record: StoredFileRecord): FileAttachment {
  return {
    id: record.id,
    name: record.name,
    mimeType: record.mimeType,
    size: record.size,
    url: record.url,
    kind: record.kind,
    createdAt: record.createdAt,
  };
}

export function listGeneratedImages(): GeneratedImageItem[] {
  const store = loadStore();
  return [...store.images].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function addGeneratedImage(params: {
  prompt: string;
  style: string;
  aspectRatio: AspectRatio;
  mimeType: string;
  buffer: Buffer;
  caption?: string;
  referenceImageName?: string;
}): Promise<GeneratedImageItem> {
  const ext =
    params.mimeType === 'image/jpeg'
      ? 'jpg'
      : params.mimeType === 'image/webp'
        ? 'webp'
        : 'png';

  const fileRecord = await saveUploadedFile({
    originalName: `geanai-${Date.now()}.${ext}`,
    mimeType: params.mimeType,
    extension: ext,
    kind: 'image',
    buffer: params.buffer,
    bucket: 'generated',
  });

  const store = loadStore();
  const item: GeneratedImageItem = {
    id: fileRecord.id,
    prompt: params.prompt,
    style: params.style,
    aspectRatio: params.aspectRatio,
    url: fileRecord.url,
    caption: params.caption,
    referenceImageName: params.referenceImageName,
    createdAt: fileRecord.createdAt,
  };
  store.images.unshift(item);
  if (store.images.length > 60) {
    store.images = store.images.slice(0, 60);
  }
  await persistStore(store);
  return item;
}

export async function deleteGeneratedImage(id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  const store = loadStore();
  const before = store.images.length;
  store.images = store.images.filter((img) => img.id !== id);
  if (store.images.length === before) return false;
  const fileRecord = store.files[id];
  if (fileRecord && fileRecord.bucket === 'generated') {
    try {
      const fullPath = resolveSafeFilePath('generated', fileRecord.storageName);
      await fsp.unlink(fullPath);
    } catch {
      // Ignore already-removed file
    }
    delete store.files[id];
  }
  await persistStore(store);
  return true;
}

export function listTranslations(): TranslationRecord[] {
  const store = loadStore();
  return [...store.translations].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function saveTranslation(
  item: Omit<TranslationRecord, 'id' | 'createdAt'>,
): Promise<TranslationRecord> {
  const store = loadStore();
  const record: TranslationRecord = {
    ...item,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  store.translations.unshift(record);
  if (store.translations.length > 50) {
    store.translations = store.translations.slice(0, 50);
  }
  await persistStore(store);
  return record;
}

export async function deleteTranslation(id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  const store = loadStore();
  const before = store.translations.length;
  store.translations = store.translations.filter((t) => t.id !== id);
  if (store.translations.length === before) return false;
  await persistStore(store);
  return true;
}

export function listStudySets(): StudySet[] {
  const store = loadStore();
  return [...store.studySets].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

export async function saveStudySet(
  item: Omit<StudySet, 'id' | 'createdAt'>,
): Promise<StudySet> {
  const store = loadStore();
  const record: StudySet = {
    ...item,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  store.studySets.unshift(record);
  if (store.studySets.length > 30) {
    store.studySets = store.studySets.slice(0, 30);
  }
  await persistStore(store);
  return record;
}

export async function deleteStudySet(id: string): Promise<boolean> {
  if (!isValidUuid(id)) return false;
  const store = loadStore();
  const before = store.studySets.length;
  store.studySets = store.studySets.filter((s) => s.id !== id);
  if (store.studySets.length === before) return false;
  await persistStore(store);
  return true;
}
