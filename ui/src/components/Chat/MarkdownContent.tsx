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
    </div>
  );
}
