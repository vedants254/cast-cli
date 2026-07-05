import { useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { CheckCircle, ArrowSquareOut, UsersThree, SignIn, ArrowRight } from 'phosphor-react';
import { useSessionStore } from '@/store/sessionStore';
import { useAgentStore } from '@/store/agentStore';
import { apiFetch } from '@/utils/api';
import { isInIframe, triggerLogin } from '@/hooks/useAuth';
import { useOrgMembership } from '@/hooks/useOrgMembership';

const ACCENT = 'var(--accent)';

interface AuthConfig {
  auth_enabled: boolean;
  org_required: boolean;
  org_name: string;
  org_join_url: string;
}

type StepStatus = 'completed' | 'active' | 'locked';

interface SetupStepProps {
  stepNumber: number;
  title: string;
  description: string;
  status: StepStatus;
  lockedReason?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: ReactNode;
  actionHref?: string;
  loading?: boolean;
}

function SetupStep({
  stepNumber, title, description, status, lockedReason,
  actionLabel, onAction, actionIcon, actionHref, loading = false,
}: SetupStepProps) {
  const isActive = status === 'active';
  const isLocked = status === 'locked';
  const isCompleted = status === 'completed';

  const btnStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '6px 20px', fontSize: '0.82rem', fontWeight: 600,
    borderRadius: 8, whiteSpace: 'nowrap', textDecoration: 'none', border: 'none',
    cursor: (isActive && !loading) ? 'pointer' : 'default',
    backgroundColor: isActive ? ACCENT : 'var(--hover-bg)',
    color: isActive ? '#fff' : 'var(--muted-text)',
    opacity: isLocked ? 0.6 : 1,
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 20px', opacity: isLocked ? 0.45 : 1, transition: 'opacity 0.2s' }}>
      {isCompleted ? (
        <CheckCircle size={24} weight="fill" style={{ color: 'var(--accent-green)', flexShrink: 0 }} />
      ) : (
        <div style={{
          width: 24, height: 24, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '0.72rem', fontWeight: 700, flexShrink: 0,
          backgroundColor: isActive ? ACCENT : 'transparent',
          border: isActive ? 'none' : '1.5px solid var(--border)',
          color: isActive ? '#fff' : 'var(--muted-text)',
        }}>
          {stepNumber}
        </div>
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontWeight: 600, fontSize: '0.88rem',
          color: isCompleted ? 'var(--muted-text)' : 'var(--text)',
          textDecoration: isCompleted ? 'line-through' : 'none',
          textDecorationColor: 'var(--muted-text)',
        }}>
          {title}
        </div>
        <div style={{ color: 'var(--muted-text)', fontSize: '0.78rem', marginTop: 2, lineHeight: 1.5 }}>
          {isLocked && lockedReason ? lockedReason : description}
        </div>
      </div>

      {isCompleted ? (
        <span style={{ color: 'var(--accent-green)', fontWeight: 600, fontSize: '0.72rem' }}>Done</span>
      ) : actionLabel ? (
        actionHref ? (
          <a href={actionHref} target="_blank" rel="noopener noreferrer" style={btnStyle} onClick={onAction}>
            {actionIcon}
            {actionLabel}
          </a>
        ) : (
          <button style={btnStyle} onClick={onAction} disabled={isLocked || loading}>
            {loading
              ? <span style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }} />
              : actionIcon}
            {loading ? 'Starting...' : actionLabel}
          </button>
        )
      ) : null}
    </div>
  );
}

export default function WelcomeScreen() {
  const { createSession } = useSessionStore();
  const { setPlan, clearPanel, user } = useAgentStore();
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);

  const inIframe = isInIframe();
  const isAuthenticated = !!user?.authenticated;
  const isDevUser = user?.username === 'dev';

  const [iframeOrgJoined, setIframeOrgJoined] = useState(() => {
    try { return localStorage.getItem('cast-org-joined') === '1'; } catch { return false; }
  });
  const joinLinkOpened = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/auth/config', { credentials: 'include' });
        if (!response.ok) return;
        const data = await response.json();
        if (!cancelled) setAuthConfig(data);
      } catch { /* backend unreachable - use dev defaults */ }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!inIframe) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || !joinLinkOpened.current) return;
      joinLinkOpened.current = false;
      try { localStorage.setItem('cast-org-joined', '1'); } catch { /* ignore */ }
      setIframeOrgJoined(true);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [inIframe]);

  const orgRequired = authConfig?.org_required ?? false;
  const orgName = authConfig?.org_name || 'the configured organization';
  const orgJoinUrl = authConfig?.org_join_url || '';
  const isOrgMember = !orgRequired || (inIframe ? iframeOrgJoined : !!user?.orgMember);
  const popupRef = useOrgMembership(isAuthenticated && !isDevUser && !inIframe && orgRequired && !isOrgMember);

  const handleJoinOrg = useCallback(() => {
    if (!orgJoinUrl) {
      setError('Organization join link is not configured.');
      return;
    }
    if (inIframe) {
      joinLinkOpened.current = true;
      window.open(orgJoinUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const popup = window.open(orgJoinUrl, 'hf-org-join', 'noopener');
    if (popup) {
      popupRef.current = popup;
    } else {
      window.open(orgJoinUrl, '_blank', 'noopener,noreferrer');
    }
  }, [popupRef, inIframe, orgJoinUrl]);

  const handleStartSession = useCallback(async () => {
    if (isCreating) return;
    setIsCreating(true);
    setError(null);
    try {
      const response = await apiFetch('/api/session', { method: 'POST' });
      if (response.status === 503) {
        const data = await response.json();
        setError(data.detail || 'Server is at capacity. Please try again later.');
        return;
      }
      if (response.status === 401) { triggerLogin(); return; }
      if (!response.ok) { setError('Failed to create session. Please try again.'); return; }
      const data = await response.json();
      createSession(data.session_id);
      setPlan([]);
      clearPanel();
    } catch { /* Redirect may throw — ignore */ }
    finally { setIsCreating(false); }
  }, [isCreating, createSession, setPlan, clearPanel]);

  const signInStatus: StepStatus = isAuthenticated ? 'completed' : 'active';
  const joinOrgStatus: StepStatus = isOrgMember ? 'completed' : isAuthenticated ? 'active' : 'locked';
  const startStatus: StepStatus = isAuthenticated && isOrgMember ? 'active' : 'locked';

  const spaceHost =
    typeof window !== 'undefined'
      ? window.location.hostname.includes('.hf.space')
        ? window.location.origin
        : 'https://cast.hf.space'
      : '';

  return (
    <div style={{
      width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: 'var(--bg)', padding: '48px 16px',
    }}>
      {/* Brand mark */}
      <div style={{ marginBottom: 16 }}>
        <span style={{ fontFamily: '"Nippo", sans-serif', fontSize: '1rem', fontWeight: 700, color: 'var(--muted-text)', letterSpacing: 0 }}>
          cast
        </span>
      </div>

      {/* Headline */}
      <h1 style={{
        fontFamily: '"Nippo", sans-serif',
        fontWeight: 700, color: 'var(--text)',
        letterSpacing: 0, fontSize: '2.5rem',
        textAlign: 'center', lineHeight: 1.1, margin: '0 0 12px',
      }}>
        Your ML research assistant
      </h1>

      {/* Subtitle */}
      <p style={{
        color: 'var(--muted-text)', maxWidth: 460,
        lineHeight: 1.7, fontSize: '0.92rem', textAlign: 'center', margin: '0 0 12px',
      }}>
        Reads papers, finds datasets, writes training scripts, and runs GPU jobs.
        Give it instructions — get a trained model back.
      </p>

      {/* Capability tags */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 32, flexWrap: 'wrap', justifyContent: 'center' }}>
        {['Papers', 'Datasets', 'Training', 'Evaluation'].map((tag) => (
          <span key={tag} style={{
            padding: '3px 12px', borderRadius: 6,
            backgroundColor: 'var(--accent-weak)', color: 'var(--accent)',
            fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.02em',
          }}>
            {tag}
          </span>
        ))}
      </div>

      {/* Setup card */}
      <div style={{
        width: '100%', maxWidth: 500,
        backgroundColor: 'var(--surface)',
        borderRadius: 12, overflow: 'hidden', boxShadow: 'var(--shadow-1)',
      }}>
        <div style={{ padding: '12px 20px' }}>
          <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--muted-text)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Get started
          </span>
        </div>

        {isDevUser ? (
          <SetupStep stepNumber={1} title="Launch Session" description="Start an AI agent session for ML engineering." status="active" actionLabel="Start" actionIcon={<ArrowRight size={16} />} onAction={handleStartSession} loading={isCreating} />
        ) : inIframe && orgRequired ? (
          <>
            <SetupStep stepNumber={1} title={`Join ${orgName}`} description="Get access to GPUs, APIs, and Hub resources." status={isOrgMember ? 'completed' : 'active'} actionLabel="Join" actionIcon={<UsersThree size={16} />} onAction={handleJoinOrg} />
            <div style={{ height: 1, backgroundColor: 'var(--hover-bg)', margin: '0 20px' }} />
            <SetupStep stepNumber={2} title="Open cast" description="Open the agent in a full browser tab." status={isOrgMember ? 'active' : 'locked'} lockedReason="Join the organization first." actionLabel="Open" actionIcon={<ArrowSquareOut size={16} />} actionHref={spaceHost} />
          </>
        ) : !orgRequired ? (
          <>
            <SetupStep stepNumber={1} title="Sign in with Hugging Face" description="Authenticate to access GPU resources and model APIs." status={signInStatus} actionLabel="Sign in" actionIcon={<SignIn size={16} />} onAction={() => triggerLogin()} />
            <div style={{ height: 1, backgroundColor: 'var(--hover-bg)', margin: '0 20px' }} />
            <SetupStep stepNumber={2} title="Launch Session" description="Start an AI agent session for ML engineering." status={isAuthenticated ? 'active' : 'locked'} lockedReason="Sign in first to continue." actionLabel="Start" actionIcon={<ArrowRight size={16} />} onAction={handleStartSession} loading={isCreating} />
          </>
        ) : (
          <>
            <SetupStep stepNumber={1} title="Sign in with Hugging Face" description="Authenticate to access GPU resources and model APIs." status={signInStatus} actionLabel="Sign in" actionIcon={<SignIn size={16} />} onAction={() => triggerLogin()} />
            <div style={{ height: 1, backgroundColor: 'var(--hover-bg)', margin: '0 20px' }} />
            <SetupStep stepNumber={2} title={`Join ${orgName}`} description="Get access to GPUs, inference APIs, and Hub resources." status={joinOrgStatus} lockedReason="Sign in first to continue." actionLabel="Join" actionIcon={<UsersThree size={16} />} onAction={handleJoinOrg} />
            <div style={{ height: 1, backgroundColor: 'var(--hover-bg)', margin: '0 20px' }} />
            <SetupStep stepNumber={3} title="Launch Session" description="Start an AI agent session for ML engineering." status={startStatus} lockedReason="Complete the steps above first." actionLabel="Start" actionIcon={<ArrowRight size={16} />} onAction={handleStartSession} loading={isCreating} />
          </>
        )}
      </div>

      {orgRequired && isAuthenticated && !isOrgMember && !isDevUser && !inIframe && (
        <span style={{ marginTop: 16, color: 'var(--muted-text)', fontSize: '0.72rem', textAlign: 'center' }}>
          This page updates automatically when you join the organization.
        </span>
      )}

      {error && (
        <div style={{
          marginTop: 24, maxWidth: 400, padding: '10px 16px', borderRadius: 8,
          border: '1px solid var(--accent)', backgroundColor: 'var(--accent-weak)',
          fontSize: '0.8rem', color: 'var(--text)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
        }}>
          <span>{error}</span>
          <button onClick={() => setError(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted-text)', padding: 0, marginLeft: 12, fontSize: 16, lineHeight: 1 }}>×</button>
        </div>
      )}

      <span style={{ marginTop: 32, color: 'var(--muted-text)', opacity: 0.4, fontSize: '0.68rem' }}>
        Conversations are stored locally in your browser.
      </span>
    </div>
  );
}
