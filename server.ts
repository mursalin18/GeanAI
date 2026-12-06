import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { Type, type Content, type Part } from '@google/genai';
import { z } from 'zod';
import {
  buildSystemInstruction,
  deriveChatTitle,
  formatApiError,
  getAiClient,
  getTtsAiClient,
  mapThinkingLevel,
  MODELS,
  withRetry,
} from './server/gemini.ts';
import {
  addGeneratedImage,
  appendChatMessages,
  clearAllChats,
  createChat,
  deleteChat,
  deleteGeneratedImage,
  deleteStudySet,
  deleteTranslation,
  ensureDirectoriesSync,
  getChat,
  getStoredFile,
  isValidUuid,
  listChats,
  listGeneratedImages,
  listStudySets,
  listTranslations,
  readStoredFileBuffer,
  resolveSafeFilePath,
  saveStudySet,
  saveTranslation,
  saveUploadedFile,
  toPublicAttachment,
  updateChatMeta,
  type StoredFileRecord,
} from './server/store.ts';
import type { ChatMessage, FileAttachment, WorkspaceMode } from './src/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
]);
const ALLOWED_TEXT_EXTS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'xml',
  'yaml',
  'yml',
  'toml',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'py',
  'rb',
  'go',
  'rs',
  'java',
  'kt',
  'swift',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'php',
  'sql',
  'sh',
  'bash',
  'html',
  'css',
  'scss',
  'env',
  'log',
]);

function classifyUpload(
  originalName: string,
  rawMime: string,
): { kind: FileAttachment['kind']; mimeType: string; extension: string } | null {
  const baseMime = rawMime.split(';')[0].trim().toLowerCase();
  const ext = path
    .extname(originalName)
    .replace(/^\./, '')
    .toLowerCase();

  if (ALLOWED_IMAGE_MIMES.has(baseMime)) {
    const safeExt =
      baseMime === 'image/jpeg'
        ? 'jpg'
        : baseMime === 'image/webp'
          ? 'webp'
          : baseMime === 'image/gif'
            ? 'gif'
            : 'png';
    return { kind: 'image', mimeType: baseMime, extension: safeExt };
  }
  if (baseMime === 'application/pdf' || ext === 'pdf') {
    return { kind: 'pdf', mimeType: 'application/pdf', extension: 'pdf' };
  }
  if (ALLOWED_AUDIO_MIMES.has(baseMime)) {
    const normalized =
      baseMime === 'audio/mp3'
        ? 'audio/mpeg'
        : baseMime === 'audio/x-wav'
          ? 'audio/wav'
          : baseMime;
    const safeExt =
      ext && /^[a-z0-9]{2,5}$/.test(ext)
        ? ext
        : normalized.split('/')[1] || 'webm';
    return { kind: 'audio', mimeType: normalized, extension: safeExt };
  }
  if (
    baseMime.startsWith('text/') ||
    baseMime === 'application/json' ||
    baseMime === 'application/xml' ||
    baseMime === 'application/javascript' ||
    baseMime === 'application/typescript' ||
    ALLOWED_TEXT_EXTS.has(ext)
  ) {
    const safeExt = ALLOWED_TEXT_EXTS.has(ext) ? ext : 'txt';
    return { kind: 'text', mimeType: 'text/plain', extension: safeExt };
  }
  return null;
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB per file
    files: 4,
  },
});

const workspaceModeSchema = z.enum([
  'chat',
  'voice',
  'image',
  'code',
  'translate',
  'study',
]);

const createChatSchema = z.object({
  mode: workspaceModeSchema.optional().default('chat'),
  title: z.string().trim().min(1).max(120).optional(),
});

const patchChatSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  pinned: z.boolean().optional(),
});

const chatStreamSchema = z.object({
  chatId: z.string().uuid().optional(),
  mode: workspaceModeSchema.optional().default('chat'),
  message: z.string().max(32000).default(''),
  attachmentIds: z.array(z.string().uuid()).max(4).optional().default([]),
  thinkingDepth: z.enum(['low', 'medium', 'high']).optional().default('medium'),
  codeTask: z.string().max(120).optional(),
  truncateFromMessageId: z.string().uuid().optional(),
});

const imageGenerateSchema = z.object({
  prompt: z.string().trim().min(2).max(2000),
  aspectRatio: z
    .enum(['1:1', '16:9', '9:16', '4:3', '3:4'])
    .optional()
    .default('1:1'),
  style: z.string().trim().max(60).optional().default('None'),
  referenceFileId: z.string().uuid().optional(),
});

const speakSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  voiceName: z
    .enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'])
    .optional()
    .default('Kore'),
  style: z.string().trim().max(120).optional(),
});

const translateSchema = z.object({
  text: z.string().trim().min(1).max(16000),
  sourceLang: z.string().trim().min(2).max(60).default('Auto-detect'),
  targetLang: z.string().trim().min(2).max(60),
  tone: z
    .enum(['Natural', 'Formal', 'Casual', 'Technical', 'Literary'])
    .optional()
    .default('Natural'),
});

const studyGenerateSchema = z.object({
  topic: z.string().trim().max(16000).default(''),
  difficulty: z
    .enum(['beginner', 'intermediate', 'advanced'])
    .optional()
    .default('intermediate'),
  attachmentIds: z.array(z.string().uuid()).max(3).optional().default([]),
  cardCount: z.number().int().min(4).max(12).optional().default(6),
  quizCount: z.number().int().min(3).max(8).optional().default(5),
});

async function buildFileParts(records: StoredFileRecord[]): Promise<Part[]> {
  const parts: Part[] = [];
  for (const record of records) {
    try {
      const buffer = await readStoredFileBuffer(record);
      if (record.kind === 'text') {
        const textContent = buffer.toString('utf8').slice(0, 60000);
        parts.push({
          text: `\n[Attached file: ${record.name}]\n\`\`\`\n${textContent}\n\`\`\`\n`,
        });
      } else {
        parts.push({
          inlineData: {
            mimeType: record.mimeType,
            data: buffer.toString('base64'),
          },
        });
      }
    } catch {
      parts.push({
        text: `[Note: attached file "${record.name}" could not be read from storage.]`,
      });
    }
  }
  return parts;
}

async function buildHistoryContents(
  messages: ChatMessage[],
): Promise<Content[]> {
  const recent = messages.slice(-20);
  const contents: Content[] = [];
  for (const msg of recent) {
    if (msg.error) continue;
    const parts: Part[] = [];
    if (msg.role === 'user' && msg.attachments?.length) {
      const records = msg.attachments
        .map((a) => getStoredFile(a.id))
        .filter((r): r is StoredFileRecord => r !== null);
      const fileParts = await buildFileParts(records);
      parts.push(...fileParts);
    }
    if (msg.content.trim()) {
      parts.push({ text: msg.content });
    }
    if (parts.length > 0) {
      contents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts,
      });
    }
  }
  return contents;
}

function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted for speech. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\|/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2800);
}

async function startServer(): Promise<void> {
  ensureDirectoriesSync();
  const app = express();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '12mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Chats CRUD
  app.get('/api/chats', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const rawMode =
      typeof req.query.mode === 'string' ? req.query.mode : undefined;
    const parsedMode = rawMode
      ? workspaceModeSchema.safeParse(rawMode)
      : undefined;
    const mode: WorkspaceMode | undefined =
      parsedMode && parsedMode.success ? parsedMode.data : undefined;
    res.json({ chats: listChats(q, mode) });
  });

  app.post('/api/chats', async (req, res) => {
    const parsed = createChatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat parameters.' });
      return;
    }
    const chat = await createChat(parsed.data.mode, parsed.data.title);
    res.status(201).json({ chat });
  });

  app.get('/api/chats/:id', (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid chat identifier.' });
      return;
    }
    const chat = getChat(id);
    if (!chat) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ chat });
  });

  app.patch('/api/chats/:id', async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid chat identifier.' });
      return;
    }
    const parsed = patchChatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update fields.' });
      return;
    }
    const updated = await updateChatMeta(id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ chat: updated });
  });

  app.delete('/api/chats/:id', async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid chat identifier.' });
      return;
    }
    const deleted = await deleteChat(id);
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.delete('/api/chats', async (req, res) => {
    const keepPinned = req.query.keepPinned === 'true';
    const removed = await clearAllChats(keepPinned);
    res.json({ removed });
  });

  // File uploads
  app.post(
    '/api/upload',
    uploadMiddleware.array('files', 4),
    async (req, res) => {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        res.status(400).json({ error: 'No files provided.' });
        return;
      }

      const uploaded: FileAttachment[] = [];
      for (const file of files) {
        const classified = classifyUpload(file.originalname, file.mimetype);
        if (!classified) {
          res.status(415).json({
            error: `Unsupported file type: "${path.basename(file.originalname)}". Supported types include images, PDF, audio, text, CSV, JSON, and source code.`,
          });
          return;
        }
        const saved = await saveUploadedFile({
          originalName: file.originalname,
          mimeType: classified.mimeType,
          extension: classified.extension,
          kind: classified.kind,
          buffer: file.buffer,
          bucket: 'uploads',
        });
        uploaded.push(toPublicAttachment(saved));
      }
      res.status(201).json({ files: uploaded });
    },
  );

  // Serve stored files safely
  app.get('/api/files/:id', (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }
    const record = getStoredFile(id);
    if (!record) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    let fullPath: string;
    try {
      fullPath = resolveSafeFilePath(record.bucket, record.storageName);
    } catch {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'File content missing.' });
      return;
    }
    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    const inlineSafe =
      record.kind === 'image' ||
      record.kind === 'audio' ||
      record.kind === 'pdf';
    const cleanFilename = record.name.replace(/["\\\r\n]/g, '_');
    res.setHeader(
      'Content-Disposition',
      `${inlineSafe ? 'inline' : 'attachment'}; filename="${cleanFilename}"`,
    );
    fs.createReadStream(fullPath).pipe(res);
  });

  // Streaming AI Chat (SSE)
  app.post('/api/chat/stream', async (req, res) => {
    const parsed = chatStreamSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid message payload.' });
      return;
    }

    const {
      chatId,
      mode,
      message,
      attachmentIds,
      thinkingDepth,
      codeTask,
      truncateFromMessageId,
    } = parsed.data;

    const trimmedMessage = message.trim();
    const attachmentRecords = attachmentIds
      .map((id) => getStoredFile(id))
      .filter((r): r is StoredFileRecord => r !== null);

    if (!trimmedMessage && attachmentRecords.length === 0) {
      res
        .status(400)
        .json({ error: 'Please enter a message or attach a file.' });
      return;
    }

    let chat = chatId ? getChat(chatId) : null;
    if (!chat) {
      chat = await createChat(
        mode,
        deriveChatTitle(trimmedMessage, attachmentRecords[0]?.name),
      );
    }

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmedMessage,
      attachments:
        attachmentRecords.length > 0
          ? attachmentRecords.map(toPublicAttachment)
          : undefined,
      createdAt: new Date().toISOString(),
      mode,
      thinkingDepth,
    };

    const existingMessages = truncateFromMessageId
      ? chat.messages.slice(
          0,
          Math.max(
            0,
            chat.messages.findIndex((m) => m.id === truncateFromMessageId),
          ),
        )
      : chat.messages;

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    const assistantMsgId = crypto.randomUUID();
    const derivedTitle = deriveChatTitle(
      trimmedMessage,
      attachmentRecords[0]?.name,
    );

    sendEvent('meta', {
      chatId: chat.id,
      userMessage: userMsg,
      assistantMessageId: assistantMsgId,
    });

    let accumulatedText = '';

    try {
      const ai = getAiClient();
      const contents = await buildHistoryContents([...existingMessages, userMsg]);
      const stream = await withRetry(() =>
        ai.models.generateContentStream({
          model: MODELS.chat,
          contents,
          config: {
            systemInstruction: buildSystemInstruction(mode, codeTask),
            thinkingConfig: {
              thinkingLevel: mapThinkingLevel(thinkingDepth),
            },
          },
        }),
      );

      for await (const chunk of stream) {
        if (clientClosed) break;
        const text = chunk.text;
        if (text) {
          accumulatedText += text;
          sendEvent('chunk', { text });
        }
      }

      const finalContent =
        accumulatedText.trim() ||
        (clientClosed
          ? 'Response stopped.'
          : 'I could not generate a response for that input.');

      const assistantMsg: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: finalContent,
        createdAt: new Date().toISOString(),
        mode,
        thinkingDepth,
      };

      const saved = await appendChatMessages(chat.id, [userMsg, assistantMsg], {
        titleIfDefault: derivedTitle,
        truncateFromMessageId,
      });

      sendEvent('done', {
        chatId: chat.id,
        title: saved?.title ?? chat.title,
        assistantMessage: assistantMsg,
      });
    } catch (error) {
      const formatted = formatApiError(error);
      if (accumulatedText.trim()) {
        const partialMsg: ChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: accumulatedText,
          createdAt: new Date().toISOString(),
          mode,
          thinkingDepth,
        };
        await appendChatMessages(chat.id, [userMsg, partialMsg], {
          titleIfDefault: derivedTitle,
          truncateFromMessageId,
        });
      }
      sendEvent('error', {
        status: formatted.status,
        error: formatted.message,
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Image Generation & Editing
  app.get('/api/images', (_req, res) => {
    res.json({ images: listGeneratedImages() });
  });

  app.post('/api/images/generate', async (req, res) => {
    const parsed = imageGenerateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid image prompt.' });
      return;
    }

    const { prompt, aspectRatio, style, referenceFileId } = parsed.data;
    const styledPrompt =
      style && style !== 'None'
        ? `${prompt}. Visual style: ${style}. High craftsmanship, refined lighting, crisp detail.`
        : prompt;

    try {
      const ai = getAiClient();
      const parts: Part[] = [];
      let referenceImageName: string | undefined;

      if (referenceFileId) {
        const refRecord = getStoredFile(referenceFileId);
        if (!refRecord || refRecord.kind !== 'image') {
          res.status(400).json({ error: 'Reference file must be a valid image.' });
          return;
        }
        const refBuffer = await readStoredFileBuffer(refRecord);
        parts.push({
          inlineData: {
            mimeType: refRecord.mimeType,
            data: refBuffer.toString('base64'),
          },
        });
        referenceImageName = refRecord.name;
      }

      parts.push({ text: styledPrompt });

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODELS.image,
          contents: { parts },
          config: {
            imageConfig: {
              aspectRatio,
            },
          },
        }),
      );

      let imageBase64: string | null = null;
      let imageMime = 'image/png';
      let caption = '';

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data && !imageBase64) {
          imageBase64 = part.inlineData.data;
          imageMime = part.inlineData.mimeType ?? 'image/png';
        } else if (part.text) {
          caption += part.text;
        }
      }

      if (!imageBase64) {
        res.status(502).json({
          error:
            caption.trim() ||
            'No image was returned for that prompt. Try rephrasing with clearer visual detail.',
        });
        return;
      }

      const saved = await addGeneratedImage({
        prompt,
        style,
        aspectRatio,
        mimeType: imageMime,
        buffer: Buffer.from(imageBase64, 'base64'),
        caption: caption.trim() || undefined,
        referenceImageName,
      });

      res.status(201).json({ image: saved });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.delete('/api/images/:id', async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid image identifier.' });
      return;
    }
    const deleted = await deleteGeneratedImage(id);
    if (!deleted) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Voice transcription
  app.post(
    '/api/voice/transcribe',
    uploadMiddleware.single('audio'),
    async (req, res) => {
      const file = req.file;
      if (!file || file.buffer.length === 0) {
        res.status(400).json({ error: 'No audio recording received.' });
        return;
      }
      const rawMime = file.mimetype.split(';')[0].trim().toLowerCase();
      const mimeType = ALLOWED_AUDIO_MIMES.has(rawMime)
        ? rawMime === 'audio/mp3'
          ? 'audio/mpeg'
          : rawMime === 'audio/x-wav'
            ? 'audio/wav'
            : rawMime
        : 'audio/webm';

      try {
        const ai = getAiClient();
        const response = await withRetry(() =>
          ai.models.generateContent({
            model: MODELS.transcribe,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: file.buffer.toString('base64'),
                  },
                },
                {
                  text: 'Transcribe this audio accurately in its spoken language. Output only the clean transcript without extra commentary.',
                },
              ],
            },
          }),
        );
        const transcript = (response.text ?? '').trim();
        res.json({ transcript });
      } catch (error) {
        const formatted = formatApiError(error);
        res.status(formatted.status).json({ error: formatted.message });
      }
    },
  );

  // Voice Text-to-Speech (unary WAV via v1beta ttsAi)
  app.post('/api/voice/speak', async (req, res) => {
    const parsed = speakSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid speech request.' });
      return;
    }

    const cleanText = stripMarkdownForSpeech(parsed.data.text);
    if (!cleanText) {
      res.status(400).json({ error: 'No speakable text provided.' });
      return;
    }

    try {
      const ttsAi = getTtsAiClient();
      const response = await withRetry(() =>
        ttsAi.models.generateContent({
          model: MODELS.tts,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style:
                      parsed.data.style ||
                      'Warm, articulate, calm AI assistant with natural phrasing',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: parsed.data.voiceName },
              },
            },
          },
        }),
      );

      let base64Audio: string | undefined;
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          base64Audio = part.inlineData.data;
          break;
        }
      }

      if (!base64Audio) {
        res.status(502).json({ error: 'Could not synthesize audio right now.' });
        return;
      }

      const wavBuffer = Buffer.from(base64Audio, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Translation Studio
  app.get('/api/translations', (_req, res) => {
    res.json({ translations: listTranslations() });
  });

  app.post('/api/translate', async (req, res) => {
    const parsed = translateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid translation request.' });
      return;
    }
    const { text, sourceLang, targetLang, tone } = parsed.data;

    try {
      const ai = getAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODELS.chat,
          contents: `Translate the following text into ${targetLang}.\nSource language hint: ${sourceLang}.\nDesired tone: ${tone}.\n\nText:\n${text}`,
          config: {
            systemInstruction:
              'You are a precision multilingual translator. Return valid JSON matching the requested schema. Include phonetic pronunciation or transliteration whenever the target language uses a non-Latin script or pronunciation differs strongly from spelling (otherwise empty string). Provide 2 concise alternative phrasings and up to 3 brief grammar/nuance notes in English.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedLang: { type: Type.STRING },
                translatedText: { type: Type.STRING },
                pronunciation: { type: Type.STRING },
                alternatives: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                notes: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'detectedLang',
                'translatedText',
                'alternatives',
                'notes',
              ],
            },
          },
        }),
      );

      const raw = JSON.parse((response.text ?? '{}').trim()) as {
        detectedLang?: string;
        translatedText?: string;
        pronunciation?: string;
        alternatives?: string[];
        notes?: string[];
      };

      const saved = await saveTranslation({
        sourceText: text,
        translatedText: raw.translatedText?.trim() || '',
        sourceLang,
        detectedLang:
          raw.detectedLang?.trim() ||
          (sourceLang === 'Auto-detect' ? 'Detected' : sourceLang),
        targetLang,
        tone,
        pronunciation: raw.pronunciation?.trim() || undefined,
        alternatives: Array.isArray(raw.alternatives)
          ? raw.alternatives.filter(Boolean).slice(0, 3)
          : [],
        notes: Array.isArray(raw.notes)
          ? raw.notes.filter(Boolean).slice(0, 4)
          : [],
      });

      res.status(201).json({ translation: saved });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.delete('/api/translations/:id', async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid translation identifier.' });
      return;
    }
    const deleted = await deleteTranslation(id);
    if (!deleted) {
      res.status(404).json({ error: 'Translation not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Study Assistant Studio
  app.get('/api/study', (_req, res) => {
    res.json({ studySets: listStudySets() });
  });

  app.post('/api/study/generate', async (req, res) => {
    const parsed = studyGenerateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid study request.' });
      return;
    }
    const { topic, difficulty, attachmentIds, cardCount, quizCount } =
      parsed.data;

    const records = attachmentIds
      .map((id) => getStoredFile(id))
      .filter((r): r is StoredFileRecord => r !== null);

    if (!topic && records.length === 0) {
      res
        .status(400)
        .json({ error: 'Enter a study topic, paste notes, or upload a file.' });
      return;
    }

    try {
      const ai = getAiClient();
      const fileParts = await buildFileParts(records);
      const promptPart: Part = {
        text: `Create a thorough, high-clarity study kit at the "${difficulty}" level.\nGenerate:\n1. A short clean title for the topic.\n2. A concise 2-3 sentence overview.\n3. Exactly ${cardCount} flashcards (front question/term, back clear answer, optional short hint).\n4. Exactly ${quizCount} multiple-choice quiz questions with 4 options each, the 0-based correctIndex, and a helpful explanation.\n5. A structured study guide with 3 to 4 sections (heading, summary, 3-4 key bullet points each).\n\nTopic / Notes:\n${topic || 'Use the attached study material as the source.'}`,
      };

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODELS.chat,
          contents: { parts: [...fileParts, promptPart] },
          config: {
            systemInstruction:
              'You are an academic study designer. Create accurate, memorable, test-ready learning materials grounded in the user topic and any attached notes. Return strict JSON matching the schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                overview: { type: Type.STRING },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                      hint: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
                quiz: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      options: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      correctIndex: { type: Type.INTEGER },
                      explanation: { type: Type.STRING },
                    },
                    required: [
                      'question',
                      'options',
                      'correctIndex',
                      'explanation',
                    ],
                  },
                },
                guide: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      heading: { type: Type.STRING },
                      summary: { type: Type.STRING },
                      keyPoints: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: ['heading', 'summary', 'keyPoints'],
                  },
                },
              },
              required: ['title', 'overview', 'flashcards', 'quiz', 'guide'],
            },
          },
        }),
      );

      const raw = JSON.parse((response.text ?? '{}').trim()) as {
        title?: string;
        overview?: string;
        flashcards?: Array<{ front: string; back: string; hint?: string }>;
        quiz?: Array<{
          question: string;
          options: string[];
          correctIndex: number;
          explanation: string;
        }>;
        guide?: Array<{
          heading: string;
          summary: string;
          keyPoints: string[];
        }>;
      };

      const saved = await saveStudySet({
        topic:
          raw.title?.trim() ||
          deriveChatTitle(topic, records[0]?.name) ||
          'Study Kit',
        difficulty,
        sourceFileName: records[0]?.name,
        overview: raw.overview?.trim() || '',
        flashcards: (raw.flashcards ?? []).map((fc) => ({
          id: crypto.randomUUID(),
          front: fc.front,
          back: fc.back,
          hint: fc.hint?.trim() || undefined,
        })),
        quiz: (raw.quiz ?? []).map((q) => {
          const opts = Array.isArray(q.options) ? q.options.slice(0, 4) : [];
          const safeIdx =
            typeof q.correctIndex === 'number' &&
            q.correctIndex >= 0 &&
            q.correctIndex < opts.length
              ? q.correctIndex
              : 0;
          return {
            id: crypto.randomUUID(),
            question: q.question,
            options: opts,
            correctIndex: safeIdx,
            explanation: q.explanation,
          };
        }),
        guide: (raw.guide ?? []).map((g) => ({
          heading: g.heading,
          summary: g.summary,
          keyPoints: Array.isArray(g.keyPoints) ? g.keyPoints : [],
        })),
      });

      res.status(201).json({ studySet: saved });
    } catch (error) {
      const formatted = formatApiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.delete('/api/study/:id', async (req, res) => {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'Invalid study set identifier.' });
      return;
    }
    const deleted = await deleteStudySet(id);
    if (!deleted) {
      res.status(404).json({ error: 'Study set not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Multer & JSON syntax error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res
          .status(413)
          .json({ error: 'File exceeds the 10 MB maximum size limit.' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        res
          .status(400)
          .json({ error: 'You can attach up to 4 files at once.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.parse.failed'
    ) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    res.status(500).json({ error: 'Internal server error.' });
  });

  // Mount Vite dev server or production static bundle
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint not found.' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GeanAI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start GeanAI server:', error);
  process.exit(1);
});
