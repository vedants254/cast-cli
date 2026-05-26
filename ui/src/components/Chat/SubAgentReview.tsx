import { useState } from 'react';
import type { PendingSubAgentReview } from '@/store/agentStore';

interface SubAgentReviewProps {
  data: PendingSubAgentReview;
  onApprove: () => void;
  onModify: (modifications: string) => void;
}

const AGENT_LABELS: Record<string, string> = {
  research: 'Research',
  web_research: 'Web Research',
  data_agent: 'Data Agent',
};

export default function SubAgentReview({ data, onApprove, onModify }: SubAgentReviewProps) {
  const [showModify, setShowModify] = useState(false);
  const [modifications, setModifications] = useState('');

  const handleSubmitModify = () => {
    const text = modifications.trim();
    if (!text) return;
    setModifications('');
    setShowModify(false);
    onModify(text);
  };

  const agentLabel = AGENT_LABELS[data.agent] || data.agent;
  const lines = data.result.split('\n');
  const visibleLines = lines.slice(0, 20);
  const hasMore = lines.length > 20;

  return (
    <div style={{
      borderRadius: 12,
      padding: '14px 16px',
      backgroundColor: 'var(--surface)',
      maxWidth: 640,
    }}>
      <div style={{
        fontSize: '0.75rem',
        fontWeight: 600,
        color: 'var(--accent)',
        marginBottom: 4,
        letterSpacing: '0.02em',
      }}>
        {agentLabel} — review required
      </div>

      <div style={{
        fontSize: '0.75rem',
        color: 'var(--muted-text)',
        marginBottom: 10,
      }}>
        {data.task}
      </div>

      <div style={{
        backgroundColor: 'var(--bg)',
        borderRadius: 6,
        padding: '10px 12px',
        marginBottom: 12,
        maxHeight: 300,
        overflow: 'auto',
      }}>
        {visibleLines.map((line, i) => (
          <div key={i} style={{
            fontSize: '0.78rem',
            color: 'var(--text)',
            lineHeight: 1.55,
            whiteSpace: 'pre-wrap',
            opacity: 0.85,
          }}>
            {line || ' '}
          </div>
        ))}
        {hasMore && (
          <div style={{ fontSize: '0.72rem', color: 'var(--muted-text)', marginTop: 4 }}>
            ... ({lines.length - 20} more lines)
          </div>
        )}
      </div>

      {showModify ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <textarea
            autoFocus
            value={modifications}
            onChange={(e) => setModifications(e.target.value)}
            placeholder="Describe what to change..."
            style={{
              width: '100%',
              minHeight: 60,
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              backgroundColor: 'var(--bg)',
              color: 'var(--text)',
              fontSize: '0.8rem',
              fontFamily: 'inherit',
              resize: 'vertical',
              outline: 'none',
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmitModify();
              }
              if (e.key === 'Escape') setShowModify(false);
            }}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={handleSubmitModify}
              disabled={!modifications.trim()}
              style={{
                padding: '5px 14px',
                borderRadius: 6,
                border: 'none',
                backgroundColor: 'var(--accent)',
                color: '#fff',
                fontSize: '0.75rem',
                fontWeight: 500,
                cursor: modifications.trim() ? 'pointer' : 'default',
                opacity: modifications.trim() ? 1 : 0.5,
              }}
            >
              Submit changes
            </button>
            <button
              onClick={() => setShowModify(false)}
              style={{
                padding: '5px 14px',
                borderRadius: 6,
                border: '1px solid var(--border)',
                backgroundColor: 'transparent',
                color: 'var(--muted-text)',
                fontSize: '0.75rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={onApprove}
            style={{
              padding: '5px 14px',
              borderRadius: 6,
              border: 'none',
              backgroundColor: 'var(--accent)',
              color: '#fff',
              fontSize: '0.75rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Approve
          </button>
          <button
            onClick={() => setShowModify(true)}
            style={{
              padding: '5px 14px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              backgroundColor: 'transparent',
              color: 'var(--text)',
              fontSize: '0.75rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Modify
          </button>
        </div>
      )}
    </div>
  );
}
