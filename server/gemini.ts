import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { ThinkingDepth, WorkspaceMode } from '../src/types.ts';

function requireApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw Object.assign(
      new Error(
        'API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      ),
      { status: 503 },
    );
  }
  return key;
}

let sharedAi: GoogleGenAI | null = null;
let sharedTtsAi: GoogleGenAI | null = null;
let cachedKey = '';

export function getAiClient(): GoogleGenAI {
  const key = requireApiKey();
  if (!sharedAi || cachedKey !== key) {
    cachedKey = key;
    sharedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    sharedTtsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

export function getTtsAiClient(): GoogleGenAI {
  getAiClient();
  return sharedTtsAi!;
}

export const MODELS = {
  chat: 'gemini-4-hydrogen',
  image: 'gemini-3.1-flash-lite-image',
  transcribe: 'gemini-3.5-transcribe',
  tts: 'gemini-3.8-flash-lite-tts',
} as const;

export function mapThinkingLevel(depth?: ThinkingDepth): ThinkingLevel {
  switch (depth) {
    case 'low':
      return ThinkingLevel.LOW;
    case 'high':
      return ThinkingLevel.HIGH;
    case 'medium':
    default:
      return ThinkingLevel.MEDIUM;
  }
}

export function buildSystemInstruction(
  mode: WorkspaceMode,
  codeTask?: string,
): string {
  switch (mode) {
    case 'code':
      return [
        'You are GeanAI, a senior principal software engineer and coding assistant.',
        'Deliver accurate, idiomatic, production-ready code with clear fenced code blocks containing explicit language tags (e.g. ```tsx, ```python, ```sql, ```html).',
        'Call out edge cases, complexity, or security considerations concisely when relevant.',
        'Prefer direct explanations followed by clean, copy-ready code without filler.',
        codeTask ? `Focus specifically on: ${codeTask}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

    case 'translate':
      return 'You are GeanAI, an expert multilingual translator and linguist. Preserve tone, nuance, idioms, and formatting accurately across languages. Explain subtle cultural or grammatical choices clearly when helpful.';

    case 'study':
      return 'You are GeanAI, a patient, rigorous personal study tutor. Break complex topics into clear steps using intuition, concrete analogies, structured lists, and quick check-for-understanding questions. Adapt explanations to the learner’s pace and attached study materials.';

    case 'voice':
      return 'You are GeanAI in live voice conversation mode. Respond in warm, natural, spoken prose that sounds effortless when read aloud. Keep replies concise (typically 2 to 5 clear sentences unless asked for detail). Avoid markdown tables, heavy bullet symbols, or raw code formatting unless explicitly requested.';

    case 'image':
      return 'You are GeanAI, a visual art director and creative collaborator. Help users craft vivid, precise image prompts covering composition, lighting, materials, camera angle, and mood.';

    case 'chat':
    default:
      return 'You are GeanAI, a helpful, clear, and thoughtful all-in-one AI assistant. Give accurate, well-structured answers using clean Markdown when it improves readability. When files or images are attached, ground your answer carefully in their actual contents.';
  }
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 2,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const status = extractStatusCode(error);
      const retryable = status === 503 || status === 502 || status === 504;
      if (!retryable || attempt === maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
    }
  }
  throw lastError;
}

export function extractStatusCode(error: unknown): number {
  if (!error || typeof error !== 'object') return 500;
  const err = error as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof err.status === 'number' && err.status >= 400 && err.status <= 599) {
    return err.status;
  }
  if (typeof err.code === 'number' && err.code >= 400 && err.code <= 599) {
    return err.code;
  }
  const msg = String(err.message ?? '');
  if (msg.includes('API_KEY_INVALID') || msg.includes('400')) return 400;
  if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) return 403;
  if (msg.includes('NOT_FOUND') || msg.includes('404')) return 404;
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) return 429;
  if (msg.includes('UNAVAILABLE') || msg.includes('503')) return 503;
  return 500;
}

export function formatApiError(error: unknown): {
  status: number;
  message: string;
} {
  const status = extractStatusCode(error);
  const rawMessage =
    error instanceof Error ? error.message : 'Unexpected server error';

  if (rawMessage.includes('Settings > Secrets')) {
    return { status, message: rawMessage };
  }
  if (status === 403 || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status: status === 403 ? 403 : 400,
      message:
        'The configured API key was rejected. Please verify or select a valid key in Settings > Secrets.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached for this model. Some features such as image generation require a billing-enabled API key in Settings > Secrets.',
    };
  }
  if (status === 404 || rawMessage.includes('NOT_FOUND')) {
    return {
      status: 404,
      message:
        'The requested AI model is currently unavailable on this account. Please try again shortly.',
    };
  }
  if (status === 503) {
    return {
      status: 503,
      message:
        'The AI service is temporarily overloaded. Please wait a moment and try again.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: 'Unable to complete the request right now. Please try again.',
  };
}

export function deriveChatTitle(prompt: string, attachmentName?: string): string {
  const cleaned = prompt
    .replace(/```[\s\S]*?```/g, ' code ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned) {
    const words = cleaned.split(' ').slice(0, 8).join(' ');
    return words.length > 56 ? `${words.slice(0, 56).trim()}…` : words;
  }
  if (attachmentName) {
    return `Analysis: ${attachmentName.slice(0, 42)}`;
  }
  return 'New conversation';
}
