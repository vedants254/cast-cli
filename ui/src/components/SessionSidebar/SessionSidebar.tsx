import { useCallback, useState } from 'react';
import { Plus, Trash, ChatCircle } from 'phosphor-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useSessionStore } from '@/store/sessionStore';
import { useAgentStore } from '@/store/agentStore';
import { apiFetch } from '@/utils/api';

interface SessionSidebarProps {
  onClose?: () => void;
}

export default function SessionSidebar({ onClose }: SessionSidebarProps) {
  const { sessions, activeSessionId, createSession, deleteSession, switchSession } = useSessionStore();
  const { setPlan, clearPanel } = useAgentStore();
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [capacityError, setCapacityError] = useState<string | null>(null);

  const handleNewSession = useCallback(async () => {
    if (isCreatingSession) return;
    setIsCreatingSession(true);
    setCapacityError(null);
    try {
      const response = await apiFetch('/api/session', { method: 'POST' });
      if (response.status === 503) {
        const data = await response.json();
        setCapacityError(data.detail || 'Server is at capacity.');
        return;
      }
      const data = await response.json();
      createSession(data.session_id);
      setPlan([]);
      clearPanel();
      onClose?.();
    } catch {
      setCapacityError('Failed to create session.');
    } finally {
      setIsCreatingSession(false);
    }
  }, [isCreatingSession, createSession, setPlan, clearPanel, onClose]);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteClick = useCallback((sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(sessionId);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!confirmDeleteId || isDeleting) return;
    const sessionId = confirmDeleteId;
    setIsDeleting(true);
    const isLastSession = sessions.length === 1;
    useAgentStore.getState().clearSessionState(sessionId);
    try {
      await apiFetch(`/api/session/${sessionId}`, { method: 'DELETE' });
      deleteSession(sessionId);
    } catch {
      deleteSession(sessionId);
    }
    if (isLastSession) {
      try {
        const response = await apiFetch('/api/session', { method: 'POST' });
        if (response.ok) {
          const data = await response.json();
          createSession(data.session_id);
          setPlan([]);
          clearPanel();
        }
      } catch (error) {
        console.error('Failed to create new session after deleting last one:', error);
      }
    }
    setIsDeleting(false);
    setConfirmDeleteId(null);
  }, [deleteSession, confirmDeleteId, isDeleting, sessions, createSession, setPlan, clearPanel]);

  const handleSelect = useCallback((sessionId: string) => {
    switchSession(sessionId);
    onClose?.();
  }, [switchSession, onClose]);

  const formatTime = (d: string) =>
    new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg)' }}>
      {/* Header */}
      <div style={{ padding: '20px 16px 12px', display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: 'var(--accent)', flexShrink: 0 }} />
        <span style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text)', letterSpacing: '-0.01em' }}>cast</span>
      </div>

      <div style={{ padding: '0 16px 8px' }}>
        <span style={{ color: 'var(--muted-text)', fontSize: '0.65rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Sessions
        </span>
      </div>

      {capacityError && (
        <div style={{
          margin: '0 12px 8px',
          padding: '8px 12px',
          borderRadius: 8,
          border: '1px solid var(--accent)',
          backgroundColor: 'var(--accent-weak)',
          fontSize: '0.7rem',
          color: 'var(--text)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
        }}>
          <span>{capacityError}</span>
          <button onClick={() => setCapacityError(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted-text)', padding: 0, marginLeft: 8, fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}

      {/* Session list */}
      <div style={{ flex: 1, overflow: 'auto', padding: '4px 6px' }} className="sidebar-scroll">
        <style>{`
          .sidebar-scroll::-webkit-scrollbar { width: 4px; }
          .sidebar-scroll::-webkit-scrollbar-thumb { background: var(--scrollbar-thumb); border-radius: 2px; }
          .session-item .session-delete { opacity: 0; transition: opacity 0.12s; }
          .session-item:hover .session-delete { opacity: 1; }
        `}</style>

        {sessions.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '64px 24px', gap: 8 }}>
            <ChatCircle size={24} style={{ color: 'var(--muted-text)', opacity: 0.2 }} />
            <span style={{ color: 'var(--muted-text)', opacity: 0.5, textAlign: 'center', fontSize: '0.72rem', lineHeight: 1.5 }}>
              No sessions yet
            </span>
          </div>
        ) : (
          [...sessions].reverse().map((session, index) => {
            const num = sessions.length - index;
            const isSelected = session.id === activeSessionId;
            return (
              <div
                key={session.id}
                className="session-item"
                onClick={() => handleSelect(session.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 12px',
                  marginBottom: 2,
                  borderRadius: 8,
                  cursor: 'pointer',
                  transition: 'background-color 0.12s ease',
                  backgroundColor: isSelected ? 'var(--hover-bg)' : 'transparent',
                  borderLeft: isSelected ? '2px solid var(--accent)' : '2px solid transparent',
                }}
                onMouseEnter={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--hover-bg)'; }}
                onMouseLeave={(e) => { if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontWeight: isSelected ? 600 : 400, color: 'var(--text)', fontSize: '0.84rem',
                    lineHeight: 1.4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>
                    {session.title.startsWith('Chat ') ? `Session ${String(num).padStart(2, '0')}` : session.title}
                  </div>
                  <div style={{ color: 'var(--muted-text)', fontSize: '0.65rem', lineHeight: 1.2 }}>
                    {formatTime(session.createdAt)}
                  </div>
                </div>

                {session.needsAttention && !isSelected && (
                  <div style={{
                    width: 7, height: 7, borderRadius: '50%', backgroundColor: 'var(--accent)', flexShrink: 0,
                    animation: 'pulse 2s ease-in-out infinite',
                  }} />
                )}

                <button
                  className="session-delete"
                  onClick={(e) => handleDeleteClick(session.id, e)}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer', padding: 0,
                    width: 24, height: 24, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    borderRadius: 4, color: 'var(--muted-text)',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--accent-red)'; e.currentTarget.style.backgroundColor = 'rgba(220,38,38,0.06)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--muted-text)'; e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <Trash size={14} />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div style={{ borderTop: '1px solid var(--border)', opacity: 0.5 }} />
      <div style={{ padding: 12, flexShrink: 0 }}>
        <button
          onClick={handleNewSession}
          disabled={isCreatingSession}
          style={{
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            width: '100%', padding: '8px 12px',
            border: 'none', borderRadius: 8,
            backgroundColor: 'var(--accent)', color: '#fff',
            fontSize: '0.82rem', fontWeight: 600,
            cursor: isCreatingSession ? 'not-allowed' : 'pointer',
            transition: 'all 0.12s ease',
            opacity: isCreatingSession ? 0.5 : 1,
          }}
        >
          {isCreatingSession ? (
            <>
              <span style={{ width: 12, height: 12, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
              Creating...
            </>
          ) : (
            <>
              <Plus size={16} />
              New Task
            </>
          )}
        </button>
      </div>

      {/* Delete confirmation dialog */}
      <Dialog open={!!confirmDeleteId} onOpenChange={(open) => { if (!open && !isDeleting) setConfirmDeleteId(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete conversation?</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogDescription>
              This will permanently remove this conversation and its history.
            </DialogDescription>
          </DialogBody>
          <DialogFooter>
            <button
              onClick={() => setConfirmDeleteId(null)}
              disabled={isDeleting}
              style={{
                background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted-text)',
                fontSize: '0.82rem', padding: '6px 16px', borderRadius: 6,
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleDeleteConfirm}
              disabled={isDeleting}
              style={{
                border: 'none', cursor: isDeleting ? 'not-allowed' : 'pointer',
                fontSize: '0.82rem', padding: '6px 20px', borderRadius: 6,
                backgroundColor: 'var(--accent-red)', color: '#fff',
                display: 'inline-flex', alignItems: 'center', gap: 8,
                opacity: isDeleting ? 0.7 : 1,
              }}
            >
              {isDeleting && (
                <span style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
              )}
              {isDeleting ? 'Deleting...' : 'Delete'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
