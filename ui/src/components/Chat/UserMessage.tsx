import type { UIMessage } from 'ai';
import type { MessageMeta } from '@/types/agent';

interface UserMessageProps {
  message: UIMessage;
  isLastTurn?: boolean;
  onUndoTurn?: () => void;
  onEditAndRegenerate?: (messageId: string, newText: string) => void | Promise<void>;
  isProcessing?: boolean;
}

function extractText(message: UIMessage): string {
  return message.parts
    .filter((p): p is Extract<typeof p, { type: 'text' }> => p.type === 'text')
    .map(p => p.text)
    .join('');
}

export default function UserMessage({ message }: UserMessageProps) {
  const text = extractText(message);
  const meta = message.metadata as MessageMeta | undefined;
  const timeStr = meta?.createdAt
    ? new Date(meta.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="flex flex-row items-start justify-end">
      <div style={{
        maxWidth: '72%',
        backgroundColor: 'var(--accent-weak)',
        borderRadius: '8px',
        borderTopRightRadius: '2px',
        padding: '10px 16px',
        border: '1px solid var(--border)',
      }}>
        <p style={{ fontSize: '0.875rem', lineHeight: 1.6, color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }}>
          {text}
        </p>
        {timeStr && (
          <span style={{ color: 'var(--muted-text)', marginTop: 3, display: 'block', textAlign: 'right', fontSize: '0.62rem', opacity: 0.5 }}>
            {timeStr}
          </span>
        )}
      </div>
    </div>
  );
}
