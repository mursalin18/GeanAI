import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  RefreshCw,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { AspectRatio, FileAttachment, GeneratedImageItem } from '../types';
import {
  fetchGeneratedImages,
  formatShortDate,
  generateStudioImage,
  removeGeneratedImage,
  uploadFiles,
} from '../lib/api';

interface ImageWorkspaceProps {
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onSendToChat: (attachment: FileAttachment, prompt: string) => void;
}

const ASPECT_RATIOS: Array<{ value: AspectRatio; label: string }> = [
  { value: '1:1', label: '1:1 Square' },
  { value: '16:9', label: '16:9 Wide' },
  { value: '4:3', label: '4:3 Classic' },
  { value: '3:4', label: '3:4 Portrait' },
  { value: '9:16', label: '9:16 Story' },
];

const STYLES = [
  'None',
  'Photorealistic',
  'Editorial',
  'Architectural',
  'Minimalist 3D',
  'Illustration',
];

const CURATED_STARTERS: GeneratedImageItem[] = [
  {
    id: 'starter-pavilion',
    prompt:
      'Minimalist brutalist concrete and glass architectural pavilion overlooking a calm dark Nordic fjord at blue hour twilight, soft warm interior glow reflecting on still water, subtle indigo and violet sky.',
    style: 'Architectural',
    aspectRatio: '16:9',
    url: '/src/assets/images/studio_glass_pavilion_1796575354818.jpg',
    createdAt: '2026-12-06T08:00:00.000Z',
    isStarter: true,
  },
  {
    id: 'starter-prism',
    prompt:
      'Precision optical borosilicate glass prism resting on matte black anodized slate, refracting a crisp beam of light into cobalt blue, indigo, and soft violet caustics, macro studio photography.',
    style: 'Photorealistic',
    aspectRatio: '1:1',
    url: '/src/assets/images/studio_optical_prism_1796575357083.jpg',
    createdAt: '2026-12-06T07:50:00.000Z',
    isStarter: true,
  },
  {
    id: 'starter-observatory',
    prompt:
      'Matte obsidian and brushed titanium astronomical observatory dome perched on a high-altitude volcanic basalt ridge under a clear deep navy night sky with soft rim lighting.',
    style: 'Editorial',
    aspectRatio: '4:3',
    url: '/src/assets/images/studio_orbital_observatory_1796575357303.jpg',
    createdAt: '2026-12-06T07:40:00.000Z',
    isStarter: true,
  },
];

function ResilientImage({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#0F172A] via-[#171B36] to-[#1E1438] text-slate-400 p-6 ${className}`}
      >
        <ImageIcon className="w-7 h-7 text-indigo-400/70" />
        <span className="text-xs text-center line-clamp-2 max-w-[200px]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function ImageWorkspace({
  onNotify,
  onSendToChat,
}: ImageWorkspaceProps) {
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('1:1');
  const [style, setStyle] = useState('Photorealistic');
  const [referenceFile, setReferenceFile] = useState<FileAttachment | null>(
    null,
  );
  const [uploadingRef, setUploadingRef] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [gallery, setGallery] = useState<GeneratedImageItem[]>([]);
  const [loadingGallery, setLoadingGallery] = useState(true);
  const [selected, setSelected] = useState<GeneratedImageItem | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchGeneratedImages()
      .then((items) => {
        if (active) setGallery(items);
      })
      .catch(() => {
        // Silently show empty user gallery on initial load
      })
      .finally(() => {
        if (active) setLoadingGallery(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const handleUploadReference = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('Please select a PNG, JPEG, or WebP reference image.', 'error');
      return;
    }
    setUploadingRef(true);
    try {
      const uploaded = await uploadFiles([file]);
      if (uploaded[0]) setReferenceFile(uploaded[0]);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Reference upload failed.',
        'error',
      );
    } finally {
      setUploadingRef(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGenerate = async () => {
    const cleanPrompt = prompt.trim();
    if (cleanPrompt.length < 2 || generating) return;
    setGenerating(true);
    setErrorBanner(null);
    try {
      const created = await generateStudioImage({
        prompt: cleanPrompt,
        aspectRatio,
        style,
        referenceFileId: referenceFile?.id,
      });
      setGallery((prev) => [created, ...prev]);
      setSelected(created);
      onNotify('Image generated and saved to gallery.', 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Image generation failed.';
      setErrorBanner(message);
      onNotify(message, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await removeGeneratedImage(id);
      setGallery((prev) => prev.filter((item) => item.id !== id));
      if (selected?.id === id) setSelected(null);
      onNotify('Image removed from gallery.', 'info');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not delete image.',
        'error',
      );
    }
  };

  const handleRemix = (item: GeneratedImageItem) => {
    setPrompt(item.prompt);
    setAspectRatio(item.aspectRatio);
    setStyle(STYLES.includes(item.style) ? item.style : 'None');
    setSelected(null);
    onNotify('Prompt loaded into composer.', 'info');
  };

  const handleCopyPrompt = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1600);
    } catch {
      onNotify('Unable to copy prompt.', 'error');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto gean-aurora">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-10 pb-safe">
        {/* Header & Composer */}
        <section className="max-w-3xl mx-auto">
          <div className="text-center mb-6">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Image <span className="gean-gradient-text">Studio</span>
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Generate high-craft visuals from text or upload a reference photo to edit and restyle.
            </p>
          </div>

          <div className="rounded-2xl bg-[#101524] border border-slate-700/65 focus-within:border-indigo-500/70 transition-colors p-4 shadow-xl shadow-black/40 space-y-3.5">
            {referenceFile && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#161E31] border border-slate-700/70 p-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <ResilientImage
                    src={referenceFile.url}
                    alt={referenceFile.name}
                    className="w-11 h-11 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-white truncate">
                      Editing reference: {referenceFile.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Describe the edits, lighting, or additions you want applied.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReferenceFile(null)}
                  aria-label="Remove reference image"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/70 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void handleGenerate();
                }
              }}
              placeholder={
                referenceFile
                  ? 'Describe how to transform or edit the reference image…'
                  : 'Describe subject, environment, lighting, lens, and mood…'
              }
              aria-label="Image generation prompt"
              className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />

            {/* Controls bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadReference(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingRef || generating}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0A0E19] border border-slate-800 text-xs text-slate-200 hover:border-slate-700 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {uploadingRef ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5 text-indigo-400" />
                  )}
                  <span>{referenceFile ? 'Change ref' : 'Reference image'}</span>
                </button>

                <select
                  aria-label="Aspect ratio"
                  value={aspectRatio}
                  onChange={(e) =>
                    setAspectRatio(e.target.value as AspectRatio)
                  }
                  className="h-9 px-3 rounded-lg bg-[#0A0E19] border border-slate-800 text-xs text-slate-200 focus:border-indigo-500/70 focus:outline-none cursor-pointer"
                >
                  {ASPECT_RATIOS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Visual style"
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  className="h-9 px-3 rounded-lg bg-[#0A0E19] border border-slate-800 text-xs text-slate-200 focus:border-indigo-500/70 focus:outline-none cursor-pointer"
                >
                  {STYLES.map((s) => (
                    <option key={s} value={s}>
                      Style: {s}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={prompt.trim().length < 2 || generating}
                className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl gean-gradient gean-gradient-hover text-sm font-medium text-white disabled:opacity-40 disabled:pointer-events-none transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating…</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>{referenceFile ? 'Edit image' : 'Generate'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {errorBanner && (
            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/25 px-4 py-3 text-xs sm:text-sm text-rose-200">
              <AlertCircle className="w-4 h-4 mt-0.5 text-rose-400 shrink-0" />
              <p className="flex-1 leading-relaxed">{errorBanner}</p>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Dismiss error"
                className="text-rose-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>

        {/* User Generated Gallery */}
        {(generating || gallery.length > 0 || loadingGallery) && (
          <section className="space-y-4">
            <div className="flex items-baseline justify-between gap-4 border-b border-slate-800/80 pb-2.5">
              <h2 className="font-display text-lg font-semibold text-white">
                Your creations
              </h2>
              <span className="text-xs text-slate-400 tabular-nums">
                {gallery.length} {gallery.length === 1 ? 'image' : 'images'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {generating && (
                <div className="rounded-xl border border-indigo-500/35 bg-[#0F1524] overflow-hidden flex flex-col">
                  <div className="aspect-square flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#0F172A] via-[#151B33] to-[#1A1330]">
                    <Loader2 className="w-7 h-7 animate-spin text-indigo-400" />
                    <span className="text-xs text-slate-300">
                      Rendering image…
                    </span>
                  </div>
                  <div className="p-3.5 text-xs text-slate-400 line-clamp-2">
                    {prompt}
                  </div>
                </div>
              )}

              {gallery.map((item) => (
                <article
                  key={item.id}
                  className="group rounded-xl border border-slate-800/90 bg-[#0D121F] overflow-hidden hover:border-indigo-500/45 transition-colors flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => setSelected(item)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950 cursor-pointer"
                  >
                    <ResilientImage
                      src={item.url}
                      alt={item.prompt}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </button>
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <p className="text-xs text-slate-200 leading-relaxed line-clamp-2">
                      {item.prompt}
                    </p>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span className="truncate">
                        {item.aspectRatio} · {item.style} ·{' '}
                        {formatShortDate(item.createdAt)}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRemix(item)}
                          aria-label="Remix prompt"
                          title="Reuse prompt"
                          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <a
                          href={item.url}
                          download={`geanai-${item.id.slice(0, 8)}.png`}
                          aria-label="Download image"
                          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          aria-label="Delete image"
                          className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Curated Prompt Inspirations */}
        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-4 border-b border-slate-800/80 pb-2.5">
            <h2 className="font-display text-lg font-semibold text-white">
              Prompt inspirations
            </h2>
            <span className="text-xs text-slate-400">
              Select any piece to inspect or remix
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {CURATED_STARTERS.map((item) => (
              <article
                key={item.id}
                className="group rounded-xl border border-slate-800/90 bg-[#0D121F] overflow-hidden hover:border-indigo-500/45 transition-colors flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-slate-950 cursor-pointer"
                >
                  <ResilientImage
                    src={item.url}
                    alt={item.prompt}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
                    {item.prompt}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {item.style} · {item.aspectRatio}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemix(item)}
                      className="text-indigo-400 hover:text-indigo-300 font-medium transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Use prompt
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>

      {/* Lightbox inspector */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSelected(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl bg-[#0E1322] border border-slate-700/70 overflow-hidden shadow-2xl grid grid-cols-1 lg:grid-cols-12 max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lg:col-span-8 bg-[#06080E] flex items-center justify-center p-2 max-h-[55vh] lg:max-h-[82vh]">
              <ResilientImage
                src={selected.url}
                alt={selected.prompt}
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            </div>

            <div className="lg:col-span-4 p-5 flex flex-col justify-between gap-5 overflow-y-auto border-t lg:border-t-0 lg:border-l border-slate-800">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">
                    {selected.isStarter ? 'Curated example' : 'Generated image'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    aria-label="Close inspector"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <h3 className="text-xs font-medium text-slate-400 mb-1.5">
                    Prompt
                  </h3>
                  <p className="text-sm text-slate-100 leading-relaxed">
                    {selected.prompt}
                  </p>
                </div>

                <div className="text-xs text-slate-400 space-y-1 tabular-nums pt-2 border-t border-slate-800/80">
                  <div>
                    Aspect ratio: <span className="text-slate-200">{selected.aspectRatio}</span>
                  </div>
                  <div>
                    Style: <span className="text-slate-200">{selected.style}</span>
                  </div>
                  {selected.referenceImageName && (
                    <div className="truncate">
                      Reference: <span className="text-slate-200">{selected.referenceImageName}</span>
                    </div>
                  )}
                </div>

                {selected.caption && (
                  <p className="text-xs text-slate-400 leading-relaxed pt-2 border-t border-slate-800/80">
                    {selected.caption}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => handleRemix(selected)}
                  className="w-full inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg gean-gradient text-xs font-medium text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Remix in composer</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt(selected.prompt)}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-700/80 text-xs text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {copiedPrompt ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy prompt</span>
                      </>
                    )}
                  </button>
                  <a
                    href={selected.url}
                    download={`geanai-${selected.id.slice(0, 12)}.png`}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-700/80 text-xs text-slate-200 hover:bg-slate-800 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>
                </div>

                {!selected.isStarter && (
                  <button
                    type="button"
                    onClick={() => {
                      const attachment: FileAttachment = {
                        id: selected.id,
                        name: `geanai-${selected.id.slice(0, 8)}.png`,
                        mimeType: 'image/png',
                        size: 0,
                        url: selected.url,
                        kind: 'image',
                        createdAt: selected.createdAt,
                      };
                      setSelected(null);
                      onSendToChat(
                        attachment,
                        'Analyze the composition, lighting, and visual details of this generated image, and suggest 3 ways to iterate on it.',
                      );
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-[#151D31] text-xs text-slate-200 hover:bg-[#1B253E] transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Analyze in Chat</span>
                  </button>
                )}

                {!selected.isStarter && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(selected.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg text-xs text-rose-400 hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete from gallery</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
