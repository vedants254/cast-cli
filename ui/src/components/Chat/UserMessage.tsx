import { useState, useRef, useEffect } from 'react';
import { PencilSimple, X, Check } from 'phosphor-react';
import { Tooltip } from '@/components/ui/tooltip';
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

export default function UserMessage({
  message,
  isLastTurn = false,
  onUndoTurn,
  onEditAndRegenerate,
  isProcessing = false,
}: UserMessageProps) {
  const showUndo = isLastTurn && !isProcessing && !!onUndoTurn;
  const showEdit = !isProcessing && !!onEditAndRegenerate;
  const text = extractText(message);
  const meta = message.metadata as MessageMeta | undefined;
  const timeStr = meta?.createdAt
    ? new Date(meta.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(text);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.selectionStart = inputRef.current.value.length;
    }
  }, [isEditing]);

  const handleStartEdit = () => { setEditText(text); setIsEditing(true); };

  const handleConfirmEdit = () => {
    const trimmed = editText.trim();
    if (!trimmed || trimmed === text) { setIsEditing(false); return; }
    setIsEditing(false);
    onEditAndRegenerate?.(message.id, trimmed);
  };

  const handleCancelEdit = () => { setIsEditing(false); setEditText(text); };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleConfirmEdit(); }
    else if (e.key === 'Escape') handleCancelEdit();
  };

  return (
    <div className="group flex flex-row items-start justify-end gap-3">
      {/* Action buttons — shown on hover */}
      {!isEditing && (showUndo || showEdit) && (
        <div className="flex flex-row gap-0.5 mt-2 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
          {showEdit && (
            <Tooltip title="Edit & regenerate" side="left">
              <button
                onClick={handleStartEdit}
                className="w-6 h-6 flex items-center justify-center rounded text-[var(--muted-text)] hover:text-[var(--accent)] hover:bg-[var(--accent-weak)] transition-colors"
              >
                <PencilSimple size={14} />
              </button>
            </Tooltip>
          )}
          {showUndo && (
            <Tooltip title="Remove this turn" side="left">
              <button
                onClick={onUndoTurn}
                className="w-6 h-6 flex items-center justify-center rounded text-[var(--muted-text)] hover:text-[var(--accent-red)] hover:bg-[rgba(220,38,38,0.06)] transition-colors"
              >
                <X size={14} />
              </button>
            </Tooltip>
          )}
        </div>
      )}

      {/* Bubble */}
      <div style={{
        maxWidth: '72%',
        backgroundColor: 'var(--accent-weak)',
        borderRadius: '10px',
        borderTopRightRadius: '3px',
        padding: '12px 20px',
        border: '1px solid rgba(13, 148, 136, 0.12)',
      }}>
        {isEditing ? (
          <div className="flex flex-col gap-2">
            <textarea
              ref={inputRef}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={3}
              className="w-full resize-none bg-transparent border border-[var(--accent)] rounded-md px-3 py-2 text-[0.92rem] leading-[1.65] text-[var(--text)] focus:outline-none focus:shadow-[var(--focus)]"
              style={{ fontFamily: 'inherit' }}
            />
            <div className="flex flex-row gap-1 justify-end">
              <Tooltip title="Cancel (Esc)">
                <button
                  onClick={handleCancelEdit}
                  className="w-6 h-6 flex items-center justify-center rounded text-[var(--muted-text)] hover:text-[var(--accent-red)] transition-colors"
                >
                  <X size={16} />
                </button>
              </Tooltip>
              <Tooltip title="Confirm (Enter)">
                <button
                  onClick={handleConfirmEdit}
                  className="w-6 h-6 flex items-center justify-center rounded text-[var(--accent-green)] hover:bg-[rgba(5,150,105,0.08)] transition-colors"
                >
                  <Check size={16} />
                </button>
              </Tooltip>
            </div>
          </div>
        ) : (
          <p style={{ fontSize: '0.92rem', lineHeight: 1.65, color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: 0 }}>
            {text}
          </p>
        )}

        {timeStr && !isEditing && (
          <span style={{ color: 'var(--muted-text)', marginTop: 4, display: 'block', textAlign: 'right', fontSize: '0.68rem', opacity: 0.7 }}>
            {timeStr}
          </span>
        )}
      </div>
    </div>
  );
}
