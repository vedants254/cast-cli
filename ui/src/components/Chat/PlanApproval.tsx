import { useState } from 'react';
import { Check, PencilSimple, X } from 'phosphor-react';
import type { PendingPlanApproval } from '@/store/agentStore';

interface PlanApprovalProps {
  data: PendingPlanApproval;
  onApprove: () => void;
  onModify: (modifications: string) => void;
  onReject: () => void;
}

export default function PlanApproval({ data, onApprove, onModify, onReject }: PlanApprovalProps) {
  const [showModify, setShowModify] = useState(false);
  const [modifications, setModifications] = useState('');

  const handleSubmitModify = () => {
    const text = modifications.trim();
    if (!text) return;
    setModifications('');
    setShowModify(false);
    onModify(text);
  };

  const steps = data.plan;
  const ownerLabel = data.owner && data.owner !== 'main'
    ? `${data.owner.replace(/_/g, ' ')} plan`
    : 'Plan';

  return (
    <div style={{
      borderRadius: 12,
      backgroundColor: 'var(--surface)',
      maxWidth: 720,
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 16px',
        paddingBottom: '10px',
      }}>
        <span style={{
          fontFamily: 'inherit',
          fontSize: '0.75rem',
          fontWeight: 600,
          color: 'var(--text)',
          letterSpacing: '0.03em',
          textTransform: 'uppercase',
        }}>
          {ownerLabel} — approval required
        </span>
        <span style={{
          fontSize: '0.69rem',
          color: 'var(--muted-text)',
        }}>
          {steps.length} steps
        </span>
      </div>

      {/* Steps */}
      {steps.map((item, i) => (
        <div
          key={item.id || i}
          style={{
            display: 'flex',
            gap: 12,
            padding: '14px 16px',
            borderBottom: undefined,
          }}
        >
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 22,
            height: 22,
            borderRadius: 6,
            backgroundColor: item.status === 'completed'
              ? 'var(--accent-green)'
              : 'var(--accent-weak)',
            flexShrink: 0,
          }}>
            {item.status === 'completed' ? (
              <Check size={12} weight="bold" color="#fff" />
            ) : (
              <span style={{
                fontSize: '0.69rem',
                fontWeight: 600,
                color: 'var(--muted-text)',
              }}>
                {i + 1}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1 }}>
            <span style={{
              fontSize: '0.95rem',
              fontWeight: 600,
              color: item.status === 'completed' ? 'var(--muted-text)' : 'var(--text)',
              lineHeight: 1.4,
              textDecoration: item.status === 'completed' ? 'line-through' : 'none',
            }}>
              {item.content}
            </span>
            {item.description && (
              <span style={{
                fontSize: '0.875rem',
                color: 'var(--muted-text)',
                lineHeight: 1.5,
              }}>
                {item.description}
              </span>
            )}
          </div>
        </div>
      ))}

      {/* Modify textarea */}
      {showModify && (
        <div style={{ padding: '12px 16px' }}>
          <textarea
            autoFocus
            value={modifications}
            onChange={(e) => setModifications(e.target.value)}
            placeholder="Describe changes to the plan..."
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
          <div style={{ display: 'flex', gap: 6, paddingTop: 8 }}>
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
      )}

      {/* Action tray — 3 equal buttons */}
      {!showModify && (
        <div style={{
          display: 'flex',
          gap: 1,
          padding: '4px 12px 12px',
        }}>
          <button
            onClick={onApprove}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '10px',
              background: 'none',
              border: 'none',
              borderRadius: 6,
              cursor: 'pointer',
              transition: 'background-color 0.1s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hover-bg)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <Check size={14} weight="bold" color="var(--accent-green)" />
            <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent-green)' }}>
              Approve
            </span>
          </button>
          <button
            onClick={() => setShowModify(true)}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '10px',
              background: 'none',
              border: 'none',
              borderRadius: 6,
              cursor: 'pointer',
              transition: 'background-color 0.1s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hover-bg)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <PencilSimple size={14} color="var(--muted-text)" />
            <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--muted-text)' }}>
              Modify
            </span>
          </button>
          <button
            onClick={onReject}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '10px',
              background: 'none',
              border: 'none',
              borderRadius: 6,
              cursor: 'pointer',
              transition: 'background-color 0.1s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--hover-bg)')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <X size={14} weight="bold" color="var(--accent-red)" />
            <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent-red)' }}>
              Reject
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
