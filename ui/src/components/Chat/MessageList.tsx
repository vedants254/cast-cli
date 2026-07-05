import { useCallback, useEffect, useRef, useMemo } from 'react';
import MessageBubble from './MessageBubble';
import ActivityStatusBar from './ActivityStatusBar';
import PlanApproval from './PlanApproval';
import SubAgentReview from './SubAgentReview';
import { useAgentStore } from '@/store/agentStore';
import type { UIMessage } from 'ai';

interface MessageListProps {
  messages: UIMessage[];
  isProcessing: boolean;
  approveTools: (approvals: Array<{ tool_call_id: string; approved: boolean; feedback?: string | null }>) => Promise<boolean>;
  onUndoLastTurn: () => void | Promise<void>;
  onEditAndRegenerate?: (messageId: string, newText: string) => void | Promise<void>;
  onApprovePlan?: (approved: boolean, modifications?: string) => void;
  onSubmitSubAgentReview?: (approved: boolean, modifications?: string) => void;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function WelcomeGreeting() {
  const { user } = useAgentStore();
  const firstName = user?.name?.split(' ')[0] || user?.username;
  const greeting = firstName ? `${getGreeting()}, ${firstName}` : getGreeting();

  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3" style={{ paddingBottom: 80, textAlign: 'center' }}>
      <h1 style={{
        fontFamily: '"Nippo", sans-serif',
        fontSize: '2.2rem',
        color: 'var(--heading-text, var(--text))',
        fontWeight: 700,
        letterSpacing: 0,
        margin: 0,
        lineHeight: 1.15,
      }}>
        {greeting}
      </h1>
      <p style={{ color: 'var(--muted-text)', fontSize: '1rem', margin: 0, fontWeight: 400 }}>
        What would you like to build today?
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 10 }}>
        {['Research', 'Train', 'Evaluate', 'Ship'].map((label) => (
          <span key={label} style={{
            border: '1px solid var(--border)',
            borderRadius: 999,
            color: 'var(--muted-text)',
            background: 'var(--surface)',
            fontSize: '0.72rem',
            fontWeight: 620,
            padding: '3px 10px',
          }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function MessageList({ messages, isProcessing, approveTools, onUndoLastTurn, onEditAndRegenerate, onApprovePlan, onSubmitSubAgentReview }: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const scrollToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      stickToBottom.current = distFromBottom < 80;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (stickToBottom.current) scrollToBottom();
  }, [messages, isProcessing, scrollToBottom]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const observer = new MutationObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  const lastUserMsgId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].id;
    }
    return null;
  }, [messages]);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);

  const pendingPlanApproval = useAgentStore(s => {
    const sid = s.activeSessionId;
    return sid ? s.sessionStates[sid]?.pendingPlanApproval ?? null : null;
  });

  const pendingSubAgentReview = useAgentStore(s => {
    const sid = s.activeSessionId;
    return sid ? s.sessionStates[sid]?.pendingSubAgentReview ?? null : null;
  });

  return (
    <div
      ref={scrollContainerRef}
      style={{ flex: 1, overflow: 'auto', padding: '20px 8px 24px', display: 'flex', flexDirection: 'column' }}
    >
      <div style={{
        maxWidth: 840,
        margin: '0 auto',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
        flex: messages.length === 0 && !isProcessing ? 1 : undefined,
      }}>
        {messages.length === 0 && !isProcessing ? (
          <WelcomeGreeting />
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              isLastTurn={msg.id === lastUserMsgId}
              onUndoTurn={onUndoLastTurn}
              onEditAndRegenerate={onEditAndRegenerate}
              isProcessing={isProcessing}
              isStreaming={isProcessing && msg.id === lastAssistantId}
              approveTools={approveTools}
            />
          ))
        )}

        {pendingPlanApproval && onApprovePlan && (
          <PlanApproval
            data={pendingPlanApproval}
            onApprove={() => onApprovePlan(true)}
            onModify={(mods) => onApprovePlan(false, mods)}
            onReject={() => onApprovePlan(false, 'REJECTED')}
          />
        )}

        {pendingSubAgentReview && onSubmitSubAgentReview && (
          <SubAgentReview
            data={pendingSubAgentReview}
            onApprove={() => onSubmitSubAgentReview(true)}
            onModify={(mods) => onSubmitSubAgentReview(false, mods)}
          />
        )}

        <ActivityStatusBar />
        <div />
      </div>
    </div>
  );
}
