import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Lightbulb,
  Loader2,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Shuffle,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { FileAttachment, StudySet } from '../types';
import {
  fetchStudySets,
  formatFileSize,
  formatShortDate,
  generateStudySet,
  removeStudySet,
  uploadFiles,
} from '../lib/api';

interface StudyWorkspaceProps {
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onAskTutor: (prompt: string) => void;
}

type StudyTab = 'flashcards' | 'quiz' | 'guide';

const SAMPLE_TOPICS = [
  'Cellular respiration and ATP synthesis',
  'HTTP/3, QUIC, and TLS 1.3 handshake fundamentals',
  'Macroeconomics: monetary policy and inflation',
  'Organic chemistry functional groups and polarity',
];

export function StudyWorkspace({ onNotify, onAskTutor }: StudyWorkspaceProps) {
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<
    'beginner' | 'intermediate' | 'advanced'
  >('intermediate');
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [sets, setSets] = useState<StudySet[]>([]);
  const [activeSet, setActiveSet] = useState<StudySet | null>(null);
  const [tab, setTab] = useState<StudyTab>('flashcards');

  // Flashcards state
  const [cardOrder, setCardOrder] = useState<number[]>([]);
  const [cardPos, setCardPos] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [knownIds, setKnownIds] = useState<Set<string>>(new Set());

  // Quiz state
  const [answers, setAnswers] = useState<Record<string, number>>({});

  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchStudySets()
      .then((items) => {
        if (active) {
          setSets(items);
          if (items[0]) loadSetState(items[0]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const loadSetState = (set: StudySet) => {
    setActiveSet(set);
    setCardOrder(set.flashcards.map((_, i) => i));
    setCardPos(0);
    setFlipped(false);
    setShowHint(false);
    setKnownIds(new Set());
    setAnswers({});
  };

  // Keyboard navigation for flashcards
  useEffect(() => {
    if (!activeSet || tab !== 'flashcards') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT'
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        setCardPos((p) =>
          Math.min(Math.max(0, cardOrder.length - 1), p + 1),
        );
        setFlipped(false);
        setShowHint(false);
      } else if (e.key === 'ArrowLeft') {
        setCardPos((p) => Math.max(0, p - 1));
        setFlipped(false);
        setShowHint(false);
      } else if (e.key === ' ') {
        e.preventDefault();
        setFlipped((f) => !f);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSet, cardOrder.length, tab]);

  const handleUpload = async (fileList: FileList) => {
    const batch = Array.from(fileList).slice(0, 3 - attachments.length);
    if (batch.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await uploadFiles(batch);
      setAttachments((prev) => [...prev, ...uploaded].slice(0, 3));
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'File upload failed.',
        'error',
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleGenerate = async (overrideTopic?: string) => {
    const chosen = (overrideTopic ?? topic).trim();
    if (!chosen && attachments.length === 0) return;
    if (overrideTopic) setTopic(overrideTopic);
    setGenerating(true);
    try {
      const created = await generateStudySet({
        topic: chosen,
        difficulty,
        attachmentIds: attachments.map((a) => a.id),
        cardCount: 6,
        quizCount: 5,
      });
      setSets((prev) => [created, ...prev]);
      loadSetState(created);
      setTab('flashcards');
      setAttachments([]);
      onNotify('Study kit ready with flashcards, quiz, and guide.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not build study kit.',
        'error',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteSet = async (id: string) => {
    try {
      await removeStudySet(id);
      setSets((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeSet?.id === id) {
          if (next[0]) loadSetState(next[0]);
          else setActiveSet(null);
        }
        return next;
      });
      onNotify('Study kit deleted.', 'info');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to delete study kit.',
        'error',
      );
    }
  };

  const shuffleCards = () => {
    if (!activeSet) return;
    const next = [...cardOrder];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setCardOrder(next);
    setCardPos(0);
    setFlipped(false);
    setShowHint(false);
  };

  const currentCard =
    activeSet && cardOrder.length > 0
      ? activeSet.flashcards[cardOrder[cardPos]]
      : null;

  const answeredCount = activeSet
    ? activeSet.quiz.filter((q) => answers[q.id] !== undefined).length
    : 0;
  const correctCount = activeSet
    ? activeSet.quiz.filter((q) => answers[q.id] === q.correctIndex).length
    : 0;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto gean-aurora">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 pb-safe">
        {/* Builder Header */}
        <section className="max-w-3xl mx-auto">
          <div className="text-center mb-6">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Study <span className="gean-gradient-text">Assistant</span>
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Turn any topic, lecture notes, PDF, or diagram into interactive flashcards, practice quizzes, and structured summaries.
            </p>
          </div>

          <div className="rounded-2xl bg-[#101524] border border-slate-700/65 focus-within:border-indigo-500/70 p-4 shadow-xl shadow-black/35 space-y-3">
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center gap-2 rounded-lg bg-[#161E31] border border-slate-700/70 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <FileText className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate max-w-[160px]">{file.name}</span>
                    <span className="text-slate-500 tabular-nums">
                      {formatFileSize(file.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((a) => a.id !== file.id),
                        )
                      }
                      aria-label={`Remove ${file.name}`}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Enter a subject, paste class notes, or upload a PDF/image…"
              aria-label="Study topic or notes"
              className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf,.txt,.md,.csv"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void handleUpload(e.target.files);
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading || generating}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0A0E19] border border-slate-800 text-xs text-slate-200 hover:border-slate-700 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5 text-indigo-400" />
                  )}
                  <span>Attach notes</span>
                </button>

                <div
                  className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0A0E19] border border-slate-800"
                  role="group"
                  aria-label="Study difficulty"
                >
                  {(['beginner', 'intermediate', 'advanced'] as const).map(
                    (lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setDifficulty(lvl)}
                        className={`px-2.5 py-1 rounded-md text-xs capitalize transition-colors cursor-pointer whitespace-nowrap ${
                          difficulty === lvl
                            ? 'bg-[#182138] text-white font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {lvl}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={
                  (!topic.trim() && attachments.length === 0) || generating
                }
                className="inline-flex items-center gap-2 h-9 px-4 rounded-xl gean-gradient gean-gradient-hover text-xs font-medium text-white disabled:opacity-40 transition-all cursor-pointer whitespace-nowrap"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Building kit…</span>
                  </>
                ) : (
                  <>
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Generate study kit</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {!activeSet && (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {SAMPLE_TOPICS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void handleGenerate(sample)}
                  disabled={generating}
                  className="px-3 py-1.5 rounded-lg border border-slate-800 bg-[#0D121F] text-xs text-slate-300 hover:border-indigo-500/50 hover:text-white transition-colors cursor-pointer"
                >
                  {sample}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Saved study kits selector */}
        {sets.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-800/80">
            {sets.map((set) => {
              const selected = activeSet?.id === set.id;
              return (
                <div
                  key={set.id}
                  className={`flex items-center rounded-lg border transition-colors shrink-0 ${
                    selected
                      ? 'bg-[#161F36] border-indigo-500/55 text-white'
                      : 'bg-[#0D121F] border-slate-800/90 text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => loadSetState(set)}
                    className="px-3 py-1.5 text-xs font-medium truncate max-w-[200px] cursor-pointer"
                  >
                    {set.topic}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSet(set.id)}
                    aria-label={`Delete ${set.topic}`}
                    className="pr-2 pl-0.5 py-1.5 text-slate-500 hover:text-rose-400 transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Study Kit */}
        {activeSet && (
          <section className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-white">
                  {activeSet.topic}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {activeSet.overview}
                </p>
                <div className="text-xs text-slate-500 capitalize tabular-nums">
                  {activeSet.difficulty} · {activeSet.flashcards.length}{' '}
                  flashcards · {activeSet.quiz.length} questions ·{' '}
                  {formatShortDate(activeSet.createdAt)}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onAskTutor(
                    `Act as my personal tutor for "${activeSet.topic}" (${activeSet.difficulty} level). Give me a brief orientation and ask a diagnostic question to check my understanding.`,
                  )
                }
                className="inline-flex items-center gap-2 h-9 px-4 rounded-xl border border-indigo-500/45 bg-[#121A2E] text-xs font-medium text-indigo-200 hover:bg-[#18223D] hover:text-white transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                <span>Discuss with AI tutor</span>
              </button>
            </div>

            {/* Study Mode Tabs */}
            <div
              className="flex items-center gap-1 p-1 rounded-xl bg-[#0D121F] border border-slate-800/90 w-fit"
              role="tablist"
            >
              {(
                [
                  {
                    id: 'flashcards',
                    label: `Flashcards (${activeSet.flashcards.length})`,
                  },
                  { id: 'quiz', label: `Quiz (${activeSet.quiz.length})` },
                  {
                    id: 'guide',
                    label: `Study Guide (${activeSet.guide.length})`,
                  },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#19233B] text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* FLASHCARDS TAB */}
            {tab === 'flashcards' && currentCard && (
              <div className="max-w-2xl mx-auto space-y-5">
                <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
                  <span>
                    Card {cardPos + 1} of {cardOrder.length} ·{' '}
                    <span className="text-emerald-400">
                      {knownIds.size} mastered
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={shuffleCards}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Shuffle</span>
                  </button>
                </div>

                {/* Progress bar */}
                <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full gean-gradient transition-all duration-200"
                    style={{
                      width: `${((cardPos + 1) / Math.max(1, cardOrder.length)) * 100}%`,
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setFlipped((f) => !f)}
                  className="w-full min-h-[260px] rounded-2xl border border-slate-700/70 bg-[#101627] hover:border-indigo-500/55 p-6 sm:p-8 text-center flex flex-col items-center justify-center gap-4 transition-colors cursor-pointer shadow-lg shadow-black/30"
                >
                  <span className="text-xs font-medium text-indigo-300">
                    {flipped ? 'Answer' : 'Question · tap or press Space to flip'}
                  </span>
                  <p
                    className={`font-display leading-snug max-w-xl ${
                      flipped
                        ? 'text-lg sm:text-xl text-slate-100 font-normal'
                        : 'text-xl sm:text-2xl text-white font-semibold'
                    }`}
                  >
                    {flipped ? currentCard.back : currentCard.front}
                  </p>
                  {!flipped && currentCard.hint && showHint && (
                    <p className="text-xs text-slate-400 max-w-md pt-2 border-t border-slate-800/90">
                      Hint: {currentCard.hint}
                    </p>
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={cardPos === 0}
                      onClick={() => {
                        setCardPos((p) => Math.max(0, p - 1));
                        setFlipped(false);
                        setShowHint(false);
                      }}
                      className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-700/80 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Previous</span>
                    </button>
                    <button
                      type="button"
                      disabled={cardPos >= cardOrder.length - 1}
                      onClick={() => {
                        setCardPos((p) =>
                          Math.min(cardOrder.length - 1, p + 1),
                        );
                        setFlipped(false);
                        setShowHint(false);
                      }}
                      className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-700/80 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {!flipped && currentCard.hint && (
                      <button
                        type="button"
                        onClick={() => setShowHint((h) => !h)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                        <span>{showHint ? 'Hide hint' : 'Show hint'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setKnownIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(currentCard.id)) {
                            next.delete(currentCard.id);
                          } else {
                            next.add(currentCard.id);
                          }
                          return next;
                        });
                      }}
                      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        knownIds.has(currentCard.id)
                          ? 'bg-emerald-600/20 border border-emerald-500/50 text-emerald-300'
                          : 'border border-slate-700/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {knownIds.has(currentCard.id)
                          ? 'Mastered'
                          : 'Mark mastered'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* QUIZ TAB */}
            {tab === 'quiz' && (
              <div className="max-w-3xl space-y-5">
                {answeredCount > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D121F] px-4 py-3 text-sm tabular-nums">
                    <span className="text-slate-200">
                      Score:{' '}
                      <strong className="text-white">
                        {correctCount} / {activeSet.quiz.length}
                      </strong>{' '}
                      <span className="text-slate-400">
                        ({answeredCount} answered ·{' '}
                        {Math.round(
                          (correctCount / Math.max(1, answeredCount)) * 100,
                        )}
                        % accuracy)
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setAnswers({})}
                      className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset quiz</span>
                    </button>
                  </div>
                )}

                {activeSet.quiz.map((q, qIdx) => {
                  const chosen = answers[q.id];
                  const isAnswered = chosen !== undefined;
                  return (
                    <article
                      key={q.id}
                      className="rounded-xl border border-slate-800/90 bg-[#0D121F] p-5 space-y-4"
                    >
                      <h3 className="text-[15px] font-medium text-white leading-relaxed">
                        <span className="text-indigo-400 font-mono mr-2 tabular-nums">
                          {qIdx + 1}.
                        </span>
                        {q.question}
                      </h3>
                      <div className="space-y-2">
                        {q.options.map((opt, oIdx) => {
                          const isSelected = chosen === oIdx;
                          const isCorrect = oIdx === q.correctIndex;
                          let styleClass =
                            'border-slate-800 bg-[#0A0E19] text-slate-200 hover:border-indigo-500/45';
                          if (isAnswered) {
                            if (isCorrect) {
                              styleClass =
                                'border-emerald-500/55 bg-emerald-950/25 text-emerald-200';
                            } else if (isSelected && !isCorrect) {
                              styleClass =
                                'border-rose-500/55 bg-rose-950/25 text-rose-200';
                            } else {
                              styleClass =
                                'border-slate-800/60 bg-[#0A0E19]/60 text-slate-500';
                            }
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={isAnswered}
                              onClick={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: oIdx,
                                }))
                              }
                              className={`w-full flex items-center justify-between gap-3 text-left rounded-lg border px-3.5 py-2.5 text-sm transition-colors cursor-pointer disabled:cursor-default ${styleClass}`}
                            >
                              <span className="leading-snug">{opt}</span>
                              {isAnswered && isCorrect && (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300 shrink-0">
                                  <CheckCircle2 className="w-4 h-4" />
                                  Correct
                                </span>
                              )}
                              {isAnswered && isSelected && !isCorrect && (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-300 shrink-0">
                                  <XCircle className="w-4 h-4" />
                                  Incorrect
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {isAnswered && (
                        <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed pt-2 border-t border-slate-800/80">
                          {q.explanation}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* STUDY GUIDE TAB */}
            {tab === 'guide' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {activeSet.guide.map((section, idx) => (
                  <article
                    key={idx}
                    className="rounded-xl border border-slate-800/90 bg-[#0D121F] p-5 space-y-3"
                  >
                    <h3 className="font-display text-base font-semibold text-white">
                      {String(idx + 1).padStart(2, '0')}. {section.heading}
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      {section.summary}
                    </p>
                    <ul className="space-y-1.5 text-sm text-slate-200 list-disc pl-4 marker:text-indigo-400">
                      {section.keyPoints.map((pt, pIdx) => (
                        <li key={pIdx} className="leading-relaxed">
                          {pt}
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
