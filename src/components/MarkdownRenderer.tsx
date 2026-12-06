import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Download, Eye, Code2 } from 'lucide-react';
import { extensionForLanguage, sanitizeHref } from '../lib/api';

interface CodeBlockProps {
  language: string;
  code: string;
}

function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const normalizedLang = (language || 'text').toLowerCase();
  const canPreview = normalizedLang === 'html' || normalizedLang === 'svg';
  const lineCount = code ? code.split('\n').length : 0;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored when blocked
    }
  };

  const handleDownload = () => {
    const ext = extensionForLanguage(normalizedLang);
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `geanai-snippet.${ext}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="my-4 rounded-xl border border-slate-800/90 bg-[#080C15] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2 bg-[#0F1524] border-b border-slate-800/80 text-xs text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-slate-200 truncate">
            {normalizedLang}
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className="font-mono tabular-nums text-slate-400 whitespace-nowrap">
            {lineCount} {lineCount === 1 ? 'line' : 'lines'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canPreview && (
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {previewOpen ? (
                <>
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Code</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download code snippet"
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Save</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-200 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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

      {previewOpen && canPreview ? (
        <div className="bg-white">
          <iframe
            title="Sandboxed HTML preview"
            sandbox=""
            srcDoc={code}
            className="w-full h-72 border-0"
          />
        </div>
      ) : (
        <pre className="overflow-x-auto p-4 text-[13px] leading-6 font-mono text-slate-200">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
}

export function MarkdownRenderer({
  content,
  streaming = false,
}: MarkdownRendererProps) {
  return (
    <div className="text-[15px] leading-[1.7] text-slate-100 break-words space-y-3.5">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="leading-[1.72] text-slate-100/95">{children}</p>
          ),
          h1: ({ children }) => (
            <h1 className="text-xl font-semibold text-white mt-5 mb-2 font-display tracking-tight">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-lg font-semibold text-white mt-5 mb-2 font-display tracking-tight">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-base font-semibold text-slate-100 mt-4 mb-1.5 font-display">
              {children}
            </h3>
          ),
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1.5 text-slate-100/95 marker:text-indigo-400">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1.5 text-slate-100/95 marker:text-indigo-400 tabular-nums">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-[1.68]">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-3 rounded-xl border border-slate-800 bg-[#0F1524] px-4 py-3 text-slate-200">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-5 border-slate-800/80" />,
          a: ({ href, children }) => {
            const safeUrl = sanitizeHref(href);
            if (!safeUrl) {
              return <span className="text-indigo-300">{children}</span>;
            }
            return (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-blue-400 underline decoration-blue-400/40 underline-offset-2 hover:text-indigo-300 hover:decoration-indigo-300 transition-colors"
              >
                {children}
              </a>
            );
          },
          strong: ({ children }) => (
            <strong className="font-semibold text-white">{children}</strong>
          ),
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-sm border-collapse tabular-nums">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[#0F1524] text-slate-200 border-b border-slate-800">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-medium text-xs text-slate-300">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2.5 border-t border-slate-800/70 text-slate-200 align-top">
              {children}
            </td>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }: { className?: string; children?: ReactNode }) => {
            const raw = String(children ?? '').replace(/\n$/, '');
            const match = /language-([a-zA-Z0-9_+-]+)/.exec(className || '');
            const isBlock = Boolean(match) || raw.includes('\n');
            if (isBlock) {
              return <CodeBlock language={match?.[1] || 'text'} code={raw} />;
            }
            return (
              <code className="rounded-md bg-[#161E31] border border-slate-700/60 px-1.5 py-0.5 text-[13px] font-mono text-indigo-200">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
      {streaming && <span className="gean-cursor" aria-hidden="true" />}
    </div>
  );
}
