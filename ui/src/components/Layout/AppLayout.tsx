import { useCallback, useRef, useEffect, useState } from 'react';
import { List, CaretLeft, Moon, Sun, Export, Key, BookOpen } from 'phosphor-react';

import { useSessionStore } from '@/store/sessionStore';
import { useAgentStore } from '@/store/agentStore';
import { useLayoutStore } from '@/store/layoutStore';
import SessionSidebar from '@/components/SessionSidebar/SessionSidebar';
import SessionChat from '@/components/SessionChat';
import CodePanel from '@/components/CodePanel/CodePanel';
import WelcomeScreen from '@/components/WelcomeScreen/WelcomeScreen';
import SecretsPanel from '@/components/Settings/SecretsPanel';
import SkillsPanel from '@/components/Settings/SkillsPanel';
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
  const bg = variant === 'error'
    ? 'rgba(220, 38, 38, 0.95)'
    : 'rgba(180, 83, 9, 0.95)';
  const posStyle = position === 'top' ? { top: 12 } : { bottom: 12 };
  return (
    <div style={{
      position: 'fixed', left: '50%', transform: 'translateX(-50%)', ...posStyle,
      backgroundColor: bg, color: '#fff', borderRadius: 6, padding: '8px 14px',
      fontSize: '0.78rem', display: 'flex', alignItems: 'flex-start', gap: 10,
      boxShadow: '0 4px 20px rgba(0,0,0,0.25)', zIndex: 9999, maxWidth: 420,
      backdropFilter: 'blur(8px)',
    }}>
      <div style={{ flex: 1 }}>{children}</div>
      <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0, opacity: 0.7, fontSize: 16, lineHeight: 1 }}>×</button>
    </div>
  );
}

export default function AppLayout() {
  const { sessions, activeSessionId, deleteSession } = useSessionStore();
  const { isConnected, llmHealthError, setLlmHealthError } = useAgentStore();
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
  const [settingsPanel, setSettingsPanel] = useState<'secrets' | 'skills' | null>(null);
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

  const handleExportChat = useCallback(() => {
    const sid = activeSessionId;
    if (!sid) return;
    const session = sessions.find(s => s.id === sid);
    const title = session?.title || 'chat';
    const el = document.querySelector('.chat-pane');
    if (!el) return;
    const msgs = el.querySelectorAll('[data-role]');
    const lines: string[] = [`# ${title}`, '', `Exported: ${new Date().toLocaleString()}`, ''];
    msgs.forEach((node) => {
      const role = node.getAttribute('data-role');
      const text = node.textContent?.trim() || '';
      if (role === 'user') lines.push(`## User\n\n${text}\n`);
      else if (role === 'assistant') lines.push(`## Assistant\n\n${text}\n`);
    });
    if (lines.length <= 4) {
      const chatArea = el.querySelector('[style*="flex-direction: column"]');
      const allText = chatArea?.textContent?.trim() || '';
      if (allText) lines.push(allText);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^a-zA-Z0-9-_ ]/g, '').replace(/\s+/g, '-').toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeSessionId, sessions]);

  const llmErrorTitle = llmHealthError
    ? llmHealthError.errorType === 'credits' ? 'API credits exhausted'
      : llmHealthError.errorType === 'auth' ? 'Invalid API key'
      : llmHealthError.errorType === 'rate_limit' ? 'Rate limited'
      : llmHealthError.errorType === 'network' ? 'Provider unreachable'
      : 'LLM not connected'
    : '';

  const llmErrorDescription = llmHealthError
    ? llmHealthError.errorType === 'credits' ? 'Your API account has run out of credits. Add billing or switch providers.'
      : llmHealthError.errorType === 'auth' ? 'The API key is invalid or expired. Check your environment variables.'
      : llmHealthError.errorType === 'rate_limit' ? 'Too many requests. Wait a moment and try again.'
      : llmHealthError.errorType === 'network' ? 'Cannot reach the LLM provider. Check your network connection.'
      : 'Unable to connect to the configured model. Check your API key and model settings.'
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
          width: DRAWER_WIDTH,
          flexShrink: 0,
          marginLeft: isLeftSidebarOpen ? 0 : -DRAWER_WIDTH,
          transition: 'margin-left 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          overflow: 'hidden',
        }}>
          {sidebar}
        </div>
      )}

      {/* Mobile sidebar overlay */}
      {isMobile && (
        <>
          <div
            onClick={() => setLeftSidebarOpen(false)}
            style={{
              position: 'fixed', inset: 0,
              backgroundColor: isLeftSidebarOpen ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0)',
              backdropFilter: isLeftSidebarOpen ? 'blur(2px)' : 'none',
              zIndex: 1200,
              pointerEvents: isLeftSidebarOpen ? 'auto' : 'none',
              transition: 'background-color 0.25s ease, backdrop-filter 0.25s ease',
            }}
          />
          <div style={{
            position: 'fixed', top: 0, left: 0, bottom: 0, width: DRAWER_WIDTH,
            zIndex: 1201, boxShadow: 'var(--shadow-2)',
            transform: isLeftSidebarOpen ? 'translateX(0)' : 'translateX(-100%)',
            transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
          }}>
            {sidebar}
          </div>
        </>
      )}

      {/* Main content */}
      <div style={{ flexGrow: 1, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>
        {/* Top bar */}
        <div style={{
          height: 48,
          padding: '0 12px',
          display: 'flex',
          alignItems: 'center',
          backgroundColor: 'var(--bg)',
          zIndex: 100,
          flexShrink: 0,
        }}>
          <button
            onClick={toggleLeftSidebar}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 6, borderRadius: 6, color: 'var(--muted-text)',
              display: 'flex', alignItems: 'center',
              transition: 'color 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted-text)')}
          >
            {isLeftSidebarOpen && !isMobile ? <CaretLeft size={18} /> : <List size={18} />}
          </button>

          <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
            <span style={{ fontFamily: '"Nippo", sans-serif', fontWeight: 700, color: 'var(--text)', letterSpacing: 0, fontSize: '1.35rem' }}>
              cast
            </span>
          </div>

          {activeSessionId && (
            <button
              onClick={handleExportChat}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: 6, borderRadius: 6, color: 'var(--muted-text)',
                display: 'flex', alignItems: 'center',
                transition: 'color 0.15s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text)')}
              onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted-text)')}
            >
              <Export size={16} />
            </button>
          )}
          <button
            title="Secrets"
            onClick={() => setSettingsPanel('secrets')}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 6, borderRadius: 6, color: 'var(--muted-text)',
              display: 'flex', alignItems: 'center',
              transition: 'color 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted-text)')}
          >
            <Key size={16} />
          </button>
          <button
            title="Skills"
            onClick={() => setSettingsPanel('skills')}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 6, borderRadius: 6, color: 'var(--muted-text)',
              display: 'flex', alignItems: 'center',
              transition: 'color 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted-text)')}
          >
            <BookOpen size={16} />
          </button>
          <button
            onClick={toggleTheme}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: 6, borderRadius: 6, color: 'var(--muted-text)',
              display: 'flex', alignItems: 'center',
              transition: 'color 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted-text)')}
          >
            {themeMode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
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
                  width: 2, cursor: 'col-resize', backgroundColor: 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0, transition: 'background-color 0.2s',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--border-hover)')}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
              </div>
              <div style={{
                width: rightPanelWidth, flexShrink: 0, height: '100%', overflow: 'hidden',
                backgroundColor: 'var(--bg)',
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
          <div style={{ fontWeight: 600, fontSize: '0.8rem', marginBottom: 2 }}>{llmErrorTitle}</div>
          {llmHealthError && (
            <div style={{ fontSize: '0.72rem', opacity: 0.85, lineHeight: 1.4 }}>
              {llmErrorDescription}
            </div>
          )}
        </div>
      </Toast>

      {settingsPanel === 'secrets' && <SecretsPanel onClose={() => setSettingsPanel(null)} />}
      {settingsPanel === 'skills' && <SkillsPanel onClose={() => setSettingsPanel(null)} />}
    </div>
  );
}
