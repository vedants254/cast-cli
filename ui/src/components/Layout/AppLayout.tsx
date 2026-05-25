import { useCallback, useRef, useEffect, useState } from 'react';
import { List, CaretLeft, DotsSixVertical, Moon, Sun } from 'phosphor-react';

import { useSessionStore } from '@/store/sessionStore';
import { useAgentStore } from '@/store/agentStore';
import { useLayoutStore } from '@/store/layoutStore';
import SessionSidebar from '@/components/SessionSidebar/SessionSidebar';
import SessionChat from '@/components/SessionChat';
import CodePanel from '@/components/CodePanel/CodePanel';
import WelcomeScreen from '@/components/WelcomeScreen/WelcomeScreen';
import { apiFetch } from '@/utils/api';

const DRAWER_WIDTH = 272;

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 960);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 959px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isMobile;
}

function Toast({ open, onClose, children, position = 'bottom', variant = 'warning' }: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  position?: 'bottom' | 'top';
  variant?: 'warning' | 'error';
}) {
  if (!open) return null;
  const bg = variant === 'error' ? 'var(--accent-red)' : '#b45309';
  const posStyle = position === 'top' ? { top: 16 } : { bottom: 16 };
  return (
    <div style={{
      position: 'fixed', left: '50%', transform: 'translateX(-50%)', ...posStyle,
      backgroundColor: bg, color: '#fff', borderRadius: 8, padding: '10px 16px',
      fontSize: '0.82rem', display: 'flex', alignItems: 'flex-start', gap: 12,
      boxShadow: 'var(--shadow-2)', zIndex: 9999, maxWidth: 480,
    }}>
      <div style={{ flex: 1 }}>{children}</div>
      <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0, opacity: 0.8, fontSize: 18, lineHeight: 1 }}>×</button>
    </div>
  );
}

export default function AppLayout() {
  const { sessions, activeSessionId, deleteSession } = useSessionStore();
  const { isConnected, llmHealthError, setLlmHealthError, user } = useAgentStore();
  const {
    isLeftSidebarOpen,
    isRightPanelOpen,
    rightPanelWidth,
    themeMode,
    setRightPanelWidth,
    setLeftSidebarOpen,
    toggleLeftSidebar,
    toggleTheme,
  } = useLayoutStore();

  const isMobile = useIsMobile();
  const [showExpiredToast, setShowExpiredToast] = useState(false);
  const disconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isResizing = useRef(false);

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isResizing.current) return;
    const newWidth = window.innerWidth - e.clientX;
    const maxWidth = window.innerWidth * 0.6;
    const minWidth = 300;
    if (newWidth > minWidth && newWidth < maxWidth) setRightPanelWidth(newWidth);
  }, [setRightPanelWidth]);

  const stopResizing = useCallback(() => {
    isResizing.current = false;
    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('mouseup', stopResizing);
    document.body.style.cursor = 'default';
  }, [handleMouseMove]);

  const startResizing = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizing.current = true;
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', stopResizing);
    document.body.style.cursor = 'col-resize';
  }, [handleMouseMove, stopResizing]);

  useEffect(() => {
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', stopResizing);
    };
  }, [handleMouseMove, stopResizing]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/health/llm');
        const data = await res.json();
        if (!cancelled && data.status === 'error') {
          setLlmHealthError({ error: data.error || 'Unknown LLM error', errorType: data.error_type || 'unknown', model: data.model });
        } else if (!cancelled) {
          setLlmHealthError(null);
        }
      } catch { /* Backend unreachable */ }
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const hasAnySessions = sessions.length > 0;

  useEffect(() => {
    if (!isConnected && activeSessionId) {
      disconnectTimer.current = setTimeout(() => setShowExpiredToast(true), 2000);
    } else {
      if (disconnectTimer.current) clearTimeout(disconnectTimer.current);
      disconnectTimer.current = null;
      setShowExpiredToast(false);
    }
    return () => { if (disconnectTimer.current) clearTimeout(disconnectTimer.current); };
  }, [isConnected, activeSessionId]);

  const handleSessionDead = useCallback((deadSessionId: string) => {
    useAgentStore.getState().clearSessionState(deadSessionId);
    deleteSession(deadSessionId);
  }, [deleteSession]);

  const handleSidebarClose = useCallback(() => {
    if (isMobile) setLeftSidebarOpen(false);
  }, [isMobile, setLeftSidebarOpen]);

  const llmErrorTitle = llmHealthError
    ? llmHealthError.errorType === 'credits' ? 'API Credits Exhausted'
      : llmHealthError.errorType === 'auth' ? 'Invalid API Key'
      : llmHealthError.errorType === 'rate_limit' ? 'Rate Limited'
      : llmHealthError.errorType === 'network' ? 'LLM Provider Unreachable'
      : 'LLM Error'
    : '';

  if (!hasAnySessions) {
    return (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
        <WelcomeScreen />
      </div>
    );
  }

  const sidebar = (
    <div style={{ height: '100%', backgroundColor: 'var(--bg)', width: DRAWER_WIDTH }}>
      <SessionSidebar onClose={handleSidebarClose} />
    </div>
  );

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', position: 'relative' }}>
      {/* Desktop sidebar */}
      {!isMobile && (
        <div style={{
          width: isLeftSidebarOpen ? DRAWER_WIDTH : 0,
          flexShrink: 0,
          transition: 'width 0.2s',
          overflow: 'hidden',
          borderRight: isLeftSidebarOpen ? '1px solid var(--border)' : 'none',
        }}>
          {sidebar}
        </div>
      )}

      {/* Mobile sidebar overlay */}
      {isMobile && isLeftSidebarOpen && (
        <>
          <div
            onClick={() => setLeftSidebarOpen(false)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(2px)', zIndex: 1200 }}
          />
          <div style={{
            position: 'fixed', top: 0, left: 0, bottom: 0, width: DRAWER_WIDTH,
            zIndex: 1201, boxShadow: 'var(--shadow-2)',
          }}>
            {sidebar}
          </div>
        </>
      )}

      {/* Main content */}
      <div style={{ flexGrow: 1, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>
        {/* Top bar */}
        <div style={{
          height: isMobile ? 52 : 56,
          padding: isMobile ? '0 8px' : '0 16px',
          display: 'flex',
          alignItems: 'center',
          borderBottom: '1px solid var(--border)',
          backgroundColor: 'var(--bg)',
          zIndex: 100,
          flexShrink: 0,
        }}>
          <button
            onClick={toggleLeftSidebar}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, borderRadius: 6, color: 'var(--muted-text)', display: 'flex', alignItems: 'center' }}
          >
            {isLeftSidebarOpen && !isMobile ? <CaretLeft size={18} /> : <List size={18} />}
          </button>

          <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: 'var(--accent)', flexShrink: 0 }} />
            <span style={{ fontWeight: 700, color: 'var(--text)', letterSpacing: '-0.02em', fontSize: isMobile ? '0.9rem' : '0.95rem' }}>
              cast
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              onClick={toggleTheme}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, borderRadius: 6, color: 'var(--muted-text)', display: 'flex', alignItems: 'center' }}
            >
              {themeMode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {user?.picture ? (
              <img src={user.picture} alt={user.username || 'User'} style={{ width: 28, height: 28, borderRadius: '50%', marginLeft: 4, objectFit: 'cover' }} />
            ) : user?.username ? (
              <div style={{
                width: 28, height: 28, borderRadius: '50%', marginLeft: 4,
                backgroundColor: 'var(--accent)', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '0.75rem', fontWeight: 700,
              }}>
                {user.username[0].toUpperCase()}
              </div>
            ) : null}
          </div>
        </div>

        {/* Chat + Code Panel */}
        <div style={{ flexGrow: 1, display: 'flex', overflow: 'hidden' }}>
          <main className="chat-pane" style={{
            flexGrow: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden',
            backgroundColor: 'var(--bg)', padding: isMobile ? 8 : 16, minWidth: 0,
          }}>
            {activeSessionId ? (
              sessions.map((s) => (
                <SessionChat
                  key={s.id}
                  sessionId={s.id}
                  isActive={s.id === activeSessionId}
                  onSessionDead={handleSessionDead}
                />
              ))
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12, padding: '0 16px' }}>
                <span style={{ color: 'var(--muted-text)', fontWeight: 500, fontSize: isMobile ? '0.95rem' : '1.1rem' }}>
                  No session selected
                </span>
                <span style={{ color: 'var(--muted-text)', opacity: 0.7, fontSize: '0.85rem' }}>
                  Start a new task from the sidebar
                </span>
              </div>
            )}
          </main>

          {isRightPanelOpen && !isMobile && (
            <>
              <div
                onMouseDown={startResizing}
                style={{
                  width: 3, cursor: 'col-resize', backgroundColor: 'var(--border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0, transition: 'background-color 0.2s',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--accent)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--border)')}
              >
                <DotsSixVertical size={12} style={{ color: 'var(--muted-text)', pointerEvents: 'none' }} />
              </div>
              <div style={{
                width: rightPanelWidth, flexShrink: 0, height: '100%', overflow: 'hidden',
                borderLeft: '1px solid var(--border)', backgroundColor: 'var(--bg)',
              }}>
                <CodePanel />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Mobile code panel bottom sheet */}
      {isMobile && isRightPanelOpen && (
        <>
          <div
            onClick={() => useLayoutStore.getState().setRightPanelOpen(false)}
            style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', zIndex: 1200 }}
          />
          <div style={{
            position: 'fixed', bottom: 0, left: 0, right: 0, height: '75vh',
            borderTopLeftRadius: 16, borderTopRightRadius: 16, backgroundColor: 'var(--bg)',
            zIndex: 1201, overflow: 'hidden',
          }}>
            <CodePanel />
          </div>
        </>
      )}

      <Toast open={showExpiredToast} onClose={() => setShowExpiredToast(false)} position="bottom" variant="warning">
        Task expired — create a new task to continue.
      </Toast>

      <Toast open={!!llmHealthError} onClose={() => setLlmHealthError(null)} position="top" variant="error">
        <div>
          <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: 2 }}>{llmErrorTitle}</div>
          {llmHealthError && (
            <div style={{ fontSize: '0.78rem', opacity: 0.9 }}>
              {llmHealthError.model} — {llmHealthError.error.slice(0, 150)}
            </div>
          )}
        </div>
      </Toast>
    </div>
  );
}
