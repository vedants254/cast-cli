import { useMemo, useRef, useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownContentProps {
  content: string;
  className?: string;
  isStreaming?: boolean;
}

function useThrottledValue(value: string, isStreaming: boolean, intervalMs = 80): string {
  const [throttled, setThrottled] = useState(value);
  const lastUpdate = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestValue = useRef(value);
  latestValue.current = value;

  useEffect(() => {
    if (!isStreaming) {
      setThrottled(value);
      return;
    }
    const now = Date.now();
    const elapsed = now - lastUpdate.current;
    if (elapsed >= intervalMs) {
      setThrottled(value);
      lastUpdate.current = now;
    } else {
      if (pending.current) clearTimeout(pending.current);
      pending.current = setTimeout(() => {
        setThrottled(latestValue.current);
        lastUpdate.current = Date.now();
        pending.current = null;
      }, intervalMs - elapsed);
    }
    return () => { if (pending.current) clearTimeout(pending.current); };
  }, [value, isStreaming, intervalMs]);

  useEffect(() => {
    if (!isStreaming) setThrottled(latestValue.current);
  }, [isStreaming]);

  return throttled;
}

export default function MarkdownContent({ content, className, isStreaming = false }: MarkdownContentProps) {
  const displayContent = useThrottledValue(content, isStreaming);
  const remarkPlugins = useMemo(() => [remarkGfm], []);

  return (
    <div className={`markdown-content ${className ?? ''}`}>
      <ReactMarkdown remarkPlugins={remarkPlugins}>{displayContent}</ReactMarkdown>
      <style>{`
        .markdown-content {
          font-size: 0.925rem;
          line-height: 1.7;
          color: var(--text);
          word-break: break-word;
        }
        .markdown-content p { margin: 0 0 1.5em; }
        .markdown-content p:last-child { margin-bottom: 0; }
        .markdown-content h1, .markdown-content h2,
        .markdown-content h3, .markdown-content h4 { margin: 2em 0 0.75em; font-weight: 600; line-height: 1.3; }
        .markdown-content h1 { font-size: 1.35rem; }
        .markdown-content h2 { font-size: 1.15rem; }
        .markdown-content h3 { font-size: 1.05rem; }
        .markdown-content pre {
          background: var(--code-bg);
          padding: 1rem;
          border-radius: 8px;
          overflow: auto;
          font-size: 0.82rem;
          line-height: 1.6;
          border: 1px solid var(--tool-border);
          margin: 1.5em 0;
        }
        .markdown-content code {
          background: var(--hover-bg);
          padding: 0.1em 0.4em;
          border-radius: 4px;
          font-size: 0.84rem;
          font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
        }
        .markdown-content pre code { background: transparent; padding: 0; }
        .markdown-content a { color: var(--accent-yellow); text-decoration: none; font-weight: 500; }
        .markdown-content a:hover { text-decoration: underline; }
        .markdown-content ul, .markdown-content ol { padding-left: 1.5rem; margin: 0.75em 0; }
        .markdown-content li { margin-bottom: 0.4em; }
        .markdown-content li::marker { color: var(--muted-text); }
        .markdown-content blockquote {
          border-left: 3px solid var(--accent-yellow);
          padding-left: 1rem;
          margin: 1em 0;
          color: var(--muted-text);
          font-style: italic;
        }
        .markdown-content table {
          border-collapse: collapse;
          width: 100%;
          margin: 1.5em 0;
          font-size: 0.85rem;
          display: block;
          overflow-x: auto;
        }
        .markdown-content th {
          border-bottom: 2px solid var(--border-hover);
          background: var(--hover-bg);
          text-align: left;
          padding: 0.5rem 0.75rem;
          font-weight: 600;
          white-space: nowrap;
        }
        .markdown-content td {
          border-bottom: 1px solid var(--tool-border);
          padding: 0.5rem 0.75rem;
        }
        .markdown-content hr { border: none; border-top: 1px solid var(--border); margin: 1.5em 0; }
        .markdown-content img { max-width: 100%; border-radius: 8px; }
      `}</style>
    </div>
  );
}
