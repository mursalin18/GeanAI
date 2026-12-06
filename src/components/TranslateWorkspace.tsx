import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  FileUp,
  Languages,
  Loader2,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TranslationRecord, VoiceName } from '../types';
import {
  fetchTranslations,
  formatShortDate,
  removeTranslation,
  requestTranslation,
  synthesizeSpeech,
} from '../lib/api';

interface TranslateWorkspaceProps {
  voiceName: VoiceName;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Arabic',
  'Bengali',
  'Hindi',
  'Chinese (Simplified)',
  'Japanese',
  'Korean',
  'Portuguese',
  'Italian',
  'Russian',
  'Turkish',
  'Vietnamese',
  'Thai',
  'Indonesian',
  'Dutch',
  'Polish',
  'Swedish',
  'Urdu',
  'Ukrainian',
];

const TONES: Array<'Natural' | 'Formal' | 'Casual' | 'Technical' | 'Literary'> = [
  'Natural',
  'Formal',
  'Casual',
  'Technical',
  'Literary',
];

const SAMPLE_SNIPPETS = [
  {
    label: 'Product email',
    target: 'Japanese',
    text: 'Thank you for partnering with our engineering team this quarter. We have deployed the updated API endpoints and attached the migration checklist for your review.',
  },
  {
    label: 'Travel phrase',
    target: 'French',
    text: 'Could you recommend a quiet neighborhood café near the station with good coffee and space to work for an hour?',
  },
  {
    label: 'Technical note',
    target: 'German',
    text: 'Enable connection pooling before scaling worker replicas to avoid exhausting database sockets during peak traffic.',
  },
];

export function TranslateWorkspace({
  voiceName,
  onNotify,
}: TranslateWorkspaceProps) {
  const [sourceLang, setSourceLang] = useState('Auto-detect');
  const [targetLang, setTargetLang] = useState('Spanish');
  const [tone, setTone] = useState<
    'Natural' | 'Formal' | 'Casual' | 'Technical' | 'Literary'
  >('Natural');
  const [sourceText, setSourceText] = useState('');
  const [result, setResult] = useState<TranslationRecord | null>(null);
  const [history, setHistory] = useState<TranslationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchTranslations()
      .then((items) => {
        if (active) setHistory(items);
      })
      .catch(() => {});
    return () => {
      active = false;
      audioRef.current?.pause();
    };
  }, []);

  const handleSwap = () => {
    if (sourceLang === 'Auto-detect') {
      if (result?.detectedLang && LANGUAGES.includes(result.detectedLang)) {
        setSourceLang(targetLang);
        setTargetLang(result.detectedLang);
      } else {
        setSourceLang(targetLang);
        setTargetLang('English');
      }
    } else {
      const prevSource = sourceLang;
      setSourceLang(targetLang);
      setTargetLang(prevSource);
    }
    if (result?.translatedText) {
      setSourceText(result.translatedText);
      setResult(null);
    }
  };

  const handleTranslate = async (override?: {
    text: string;
    target?: string;
  }) => {
    const text = (override?.text ?? sourceText).trim();
    const target = override?.target ?? targetLang;
    if (!text || loading) return;
    if (override?.target) setTargetLang(override.target);
    if (override?.text) setSourceText(override.text);

    setLoading(true);
    try {
      const record = await requestTranslation({
        text,
        sourceLang,
        targetLang: target,
        tone,
      });
      setResult(record);
      setHistory((prev) => [record, ...prev.filter((i) => i.id !== record.id)]);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Translation failed.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleFileLoad = async (file: File) => {
    if (file.size > 1_000_000) {
      onNotify('Please upload a text file smaller than 1 MB.', 'error');
      return;
    }
    const text = await file.text();
    setSourceText(text.slice(0, 15000));
    onNotify(`Loaded "${file.name}" for translation.`, 'info');
    if (fileRef.current) fileRef.current.value = '';
  };

  const handleCopy = async () => {
    if (!result?.translatedText) return;
    try {
      await navigator.clipboard.writeText(result.translatedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify('Unable to access clipboard.', 'error');
    }
  };

  const handleSpeak = async () => {
    if (!result?.translatedText) return;
    if (speaking) {
      audioRef.current?.pause();
      audioRef.current = null;
      setSpeaking(false);
      return;
    }
    setLoadingAudio(true);
    try {
      const blob = await synthesizeSpeech(
        result.translatedText,
        voiceName,
        `Clear, native ${result.targetLang} pronunciation`,
      );
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      setSpeaking(true);
      audio.onended = () => {
        setSpeaking(false);
        URL.revokeObjectURL(url);
      };
      audio.onerror = () => {
        setSpeaking(false);
        URL.revokeObjectURL(url);
      };
      await audio.play();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not synthesize audio.',
        'error',
      );
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await removeTranslation(id);
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (result?.id === id) setResult(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to delete record.',
        'error',
      );
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto gean-aurora">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 pb-safe">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Translation <span className="gean-gradient-text">Studio</span>
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Context-aware translation with pronunciation guides, tone control, alternatives, and grammar notes.
            </p>
          </div>

          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-[#0D121F] border border-slate-800/90 overflow-x-auto self-start"
            role="group"
            aria-label="Translation tone"
          >
            {TONES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTone(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tone === t
                    ? 'bg-[#19233B] text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Language selector bar */}
        <div className="rounded-2xl bg-[#0F1423] border border-slate-800/90 overflow-hidden shadow-xl shadow-black/35">
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800/80 bg-[#0B101D]">
            <select
              aria-label="Source language"
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="flex-1 min-w-[130px] h-9 px-3 rounded-lg bg-[#12192B] border border-slate-700/70 text-sm text-slate-100 focus:border-indigo-500/70 focus:outline-none cursor-pointer"
            >
              <option value="Auto-detect">Auto-detect</option>
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleSwap}
              aria-label="Swap source and target languages"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/70 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>

            <select
              aria-label="Target language"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="flex-1 min-w-[130px] h-9 px-3 rounded-lg bg-[#12192B] border border-slate-700/70 text-sm text-slate-100 focus:border-indigo-500/70 focus:outline-none cursor-pointer"
            >
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>

          {/* Dual split panes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80">
            {/* Source pane */}
            <div className="flex flex-col p-4 sm:p-5 min-h-[250px]">
              <textarea
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void handleTranslate();
                  }
                }}
                placeholder="Type, paste, or load a text file to translate…"
                aria-label="Source text"
                className="flex-1 min-h-[170px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              <div className="mt-4 pt-3 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".txt,.md,.csv,.json,.srt,.html"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileLoad(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Load file</span>
                  </button>
                  <span aria-hidden="true" className="text-slate-700">
                    ·
                  </span>
                  <span>{sourceText.length.toLocaleString()} chars</span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleTranslate()}
                  disabled={!sourceText.trim() || loading}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-xl gean-gradient gean-gradient-hover text-xs font-medium text-white disabled:opacity-40 transition-all whitespace-nowrap cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Translating…</span>
                    </>
                  ) : (
                    <>
                      <Languages className="w-3.5 h-3.5" />
                      <span>Translate</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Output pane */}
            <div className="flex flex-col p-4 sm:p-5 min-h-[250px] bg-[#0C111E]">
              <div className="flex-1 min-h-[170px]">
                {loading ? (
                  <div className="flex items-center gap-2 text-sm text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                    <span>Translating into {targetLang}…</span>
                  </div>
                ) : result ? (
                  <div className="space-y-3">
                    <p className="text-[16px] leading-relaxed text-white whitespace-pre-wrap break-words">
                      {result.translatedText}
                    </p>
                    {result.pronunciation && (
                      <p className="text-xs font-mono text-indigo-300/90 leading-relaxed">
                        {result.pronunciation}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">
                    Your translation will appear here with optional pronunciation and nuance notes.
                  </p>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-800/70 flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  {result
                    ? `${result.detectedLang} → ${result.targetLang} · ${result.tone}`
                    : `${targetLang} · ${tone}`}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleSpeak()}
                    disabled={!result?.translatedText || loadingAudio}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    {loadingAudio ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                    ) : speaking ? (
                      <VolumeX className="w-3.5 h-3.5 text-indigo-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    <span>{speaking ? 'Stop' : 'Listen'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    disabled={!result?.translatedText}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Starter quick examples when no text entered */}
        {!sourceText && !result && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>Try an example:</span>
            {SAMPLE_SNIPPETS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() =>
                  void handleTranslate({
                    text: sample.text,
                    target: sample.target,
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-800 bg-[#0D121F] text-slate-200 hover:border-indigo-500/50 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {sample.label} → {sample.target}
              </button>
            ))}
          </div>
        )}

        {/* Alternatives & Linguistic Notes */}
        {result && (result.alternatives.length > 0 || result.notes.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {result.alternatives.length > 0 && (
              <section className="rounded-xl border border-slate-800/90 bg-[#0D121F] p-5 space-y-3">
                <h2 className="text-sm font-semibold text-white font-display">
                  Alternative phrasings
                </h2>
                <ul className="space-y-2.5 text-sm text-slate-200 leading-relaxed">
                  {result.alternatives.map((alt, i) => (
                    <li
                      key={i}
                      className="pt-2.5 first:pt-0 border-t first:border-t-0 border-slate-800/70"
                    >
                      {alt}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {result.notes.length > 0 && (
              <section className="rounded-xl border border-slate-800/90 bg-[#0D121F] p-5 space-y-3">
                <h2 className="text-sm font-semibold text-white font-display">
                  Nuance & grammar notes
                </h2>
                <ul className="space-y-2 text-sm text-slate-300 leading-relaxed list-disc pl-4 marker:text-indigo-400">
                  {result.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {/* Recent Translations History */}
        {history.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-baseline justify-between border-b border-slate-800/80 pb-2">
              <h2 className="font-display text-base font-semibold text-white">
                Recent translations
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {history.length} saved
              </span>
            </div>
            <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800/90 bg-[#0D121F]">
              {history.slice(0, 12).map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-4 px-4 py-3.5 hover:bg-slate-800/35 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSourceText(item.sourceText);
                      setSourceLang(item.sourceLang);
                      setTargetLang(item.targetLang);
                      setResult(item);
                    }}
                    className="flex-1 min-w-0 text-left cursor-pointer space-y-1"
                  >
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {item.detectedLang} → {item.targetLang} · {item.tone} ·{' '}
                      {formatShortDate(item.createdAt)}
                    </div>
                    <div className="text-sm text-slate-300 truncate">
                      {item.sourceText}
                    </div>
                    <div className="text-sm text-white truncate">
                      {item.translatedText}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRecord(item.id)}
                    aria-label="Delete translation"
                    className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
