export type WorkspaceMode =
  | 'chat'
  | 'voice'
  | 'image'
  | 'code'
  | 'translate'
  | 'study';

export type ThinkingDepth = 'low' | 'medium' | 'high';

export type VoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type AspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

export interface FileAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: 'image' | 'audio' | 'pdf' | 'text';
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: FileAttachment[];
  createdAt: string;
  mode?: WorkspaceMode;
  thinkingDepth?: ThinkingDepth;
  error?: boolean;
}

export interface ChatSummary {
  id: string;
  title: string;
  mode: WorkspaceMode;
  pinned: boolean;
  messageCount: number;
  preview: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSession extends ChatSummary {
  messages: ChatMessage[];
}

export interface GeneratedImageItem {
  id: string;
  prompt: string;
  style: string;
  aspectRatio: AspectRatio;
  url: string;
  caption?: string;
  referenceImageName?: string;
  createdAt: string;
  isStarter?: boolean;
}

export interface TranslationRecord {
  id: string;
  sourceText: string;
  translatedText: string;
  sourceLang: string;
  detectedLang: string;
  targetLang: string;
  tone: string;
  pronunciation?: string;
  alternatives: string[];
  notes: string[];
  createdAt: string;
}

export interface StudyFlashcard {
  id: string;
  front: string;
  back: string;
  hint?: string;
}

export interface StudyQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface StudyGuideSection {
  heading: string;
  summary: string;
  keyPoints: string[];
}

export interface StudySet {
  id: string;
  topic: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  sourceFileName?: string;
  overview: string;
  flashcards: StudyFlashcard[];
  quiz: StudyQuizQuestion[];
  guide: StudyGuideSection[];
  createdAt: string;
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
}
