import type { UIMessage } from 'ai';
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

  return (
    <div className="flex flex-row items-start justify-end">
      <div style={{
        maxWidth: '72%',
        backgroundColor: 'var(--accent-weak)',
        borderRadius: '20px',
        padding: '10px 18px',
      }}>
        <p style={{ fontSize: '0.875rem', lineHeight: 1.6, color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }}>
          {text}
        </p>
      </div>
    </div>
  );
}
