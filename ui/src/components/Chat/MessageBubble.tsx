import UserMessage from './UserMessage';
import AssistantMessage from './AssistantMessage';
import type { UIMessage } from 'ai';

interface MessageBubbleProps {
  message: UIMessage;
  isLastTurn?: boolean;
  onUndoTurn?: () => void;
  onEditAndRegenerate?: (messageId: string, newText: string) => void | Promise<void>;
  isProcessing?: boolean;
  isStreaming?: boolean;
  approveTools: (approvals: Array<{ tool_call_id: string; approved: boolean; feedback?: string | null }>) => Promise<boolean>;
}

export default function MessageBubble({
  message,
  isLastTurn = false,
  onUndoTurn,
  onEditAndRegenerate,
  isProcessing = false,
  isStreaming = false,
  approveTools,
}: MessageBubbleProps) {
  if (message.role === 'user') {
    return (
      <div data-role="user">
        <UserMessage
          message={message}
          isLastTurn={isLastTurn}
          onUndoTurn={onUndoTurn}
          onEditAndRegenerate={onEditAndRegenerate}
          isProcessing={isProcessing}
        />
      </div>
    );
  }

  if (message.role === 'assistant') {
    return (
      <div data-role="assistant">
        <AssistantMessage
          message={message}
          isStreaming={isStreaming}
          approveTools={approveTools}
        />
      </div>
    );
  }

  return null;
}
