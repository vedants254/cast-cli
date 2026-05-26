import { useMemo, useState, useCallback } from 'react';
import { Copy, Check } from 'phosphor-react';
import MarkdownContent from './MarkdownContent';
import ToolCallGroup from './ToolCallGroup';
import type { UIMessage } from 'ai';

interface AssistantMessageProps {
  message: UIMessage;
  isStreaming?: boolean;
  approveTools: (approvals: Array<{ tool_call_id: string; approved: boolean; feedback?: string | null }>) => Promise<boolean>;
}

type DynamicToolPart = Extract<UIMessage['parts'][number], { type: 'dynamic-tool' }>;

function groupParts(parts: UIMessage['parts']) {
  const groups: Array<
    | { kind: 'text'; text: string; idx: number }
    | { kind: 'tools'; tools: DynamicToolPart[]; idx: number }
  > = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.type === 'text') {
      groups.push({ kind: 'text', text: part.text, idx: i });
    } else if (part.type === 'dynamic-tool') {
      const toolPart = part as DynamicToolPart;
      const last = groups[groups.length - 1];
      if (last?.kind === 'tools') {
        last.tools.push(toolPart);
      } else {
        groups.push({ kind: 'tools', tools: [toolPart], idx: i });
      }
    }
  }
  return groups;
}

function extractPlainText(parts: UIMessage['parts']): string {
  return parts
    .filter((p): p is Extract<typeof p, { type: 'text' }> => p.type === 'text')
    .map(p => p.text)
    .join('');
}

export default function AssistantMessage({ message, isStreaming = false, approveTools }: AssistantMessageProps) {
  const groups = useMemo(() => groupParts(message.parts), [message.parts]);
  const [copied, setCopied] = useState(false);

  let lastTextIdx = -1;
  for (let i = groups.length - 1; i >= 0; i--) {
    if (groups[i].kind === 'text') { lastTextIdx = i; break; }
  }

  const handleCopy = useCallback(() => {
    const text = extractPlainText(message.parts);
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [message.parts]);

  if (groups.length === 0) return null;

  const hasText = groups.some(g => g.kind === 'text' && g.text);

  return (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {groups.map((group, i) => {
        if (group.kind === 'text' && group.text) {
          return (
            <MarkdownContent
              key={group.idx}
              content={group.text}
              isStreaming={isStreaming && i === lastTextIdx}
            />
          );
        }
        if (group.kind === 'tools' && group.tools.length > 0) {
          return (
            <ToolCallGroup
              key={group.idx}
              tools={group.tools}
              approveTools={approveTools}
            />
          );
        }
        return null;
      })}

      {hasText && !isStreaming && (
        <div style={{ display: 'flex', gap: 2 }}>
          <button
            onClick={handleCopy}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 4, borderRadius: 4, display: 'flex',
              alignItems: 'center', justifyContent: 'center',
              color: 'var(--muted-text)', opacity: 0.4,
              transition: 'opacity 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.8')}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.4')}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
        </div>
      )}
    </div>
  );
}
