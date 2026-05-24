import { useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  Box,
  Typography,
  Button,
  CircularProgress,
  Alert,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import LoginIcon from '@mui/icons-material/Login';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { useSessionStore } from '@/store/sessionStore';
import { useAgentStore } from '@/store/agentStore';
import { apiFetch } from '@/utils/api';
import { isInIframe, triggerLogin } from '@/hooks/useAuth';
import { useOrgMembership } from '@/hooks/useOrgMembership';

const ACCENT = '#0D9488';
const ORG_JOIN_URL =
  'https://huggingface.co/organizations/ml-agent-explorers/share/GzPMJUivoFPlfkvFtIqEouZKSytatKQSZT';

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
  stepNumber,
  title,
  description,
  status,
  lockedReason,
  actionLabel,
  onAction,
  actionIcon,
  actionHref,
  loading = false,
}: SetupStepProps) {
  const btnSx = {
    px: 2.5,
    py: 0.75,
    fontSize: '0.82rem',
    fontWeight: 600,
    borderRadius: '8px',
    whiteSpace: 'nowrap' as const,
    textDecoration: 'none',
    ...(status === 'active'
      ? {
          bgcolor: ACCENT,
          color: '#fff',
          '&:hover': { bgcolor: '#0F766E' },
        }
      : {
          bgcolor: 'var(--hover-bg)',
          color: 'var(--muted-text)',
          '&.Mui-disabled': { bgcolor: 'var(--hover-bg)', color: 'var(--muted-text)' },
        }),
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        px: 2.5,
        py: 2,
        opacity: status === 'locked' ? 0.45 : 1,
        transition: 'opacity 0.2s',
      }}
    >
      {status === 'completed' ? (
        <CheckCircleIcon sx={{ fontSize: 24, color: 'var(--accent-green)', flexShrink: 0 }} />
      ) : (
        <Box
          sx={{
            width: 24,
            height: 24,
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.72rem',
            fontWeight: 700,
            flexShrink: 0,
            ...(status === 'active'
              ? { bgcolor: ACCENT, color: '#fff' }
              : { bgcolor: 'transparent', border: '1.5px solid var(--border)', color: 'var(--muted-text)' }),
          }}
        >
          {stepNumber}
        </Box>
      )}

      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="subtitle2"
          sx={{
            fontWeight: 600,
            fontSize: '0.88rem',
            color: status === 'completed' ? 'var(--muted-text)' : 'var(--text)',
            ...(status === 'completed' && { textDecoration: 'line-through', textDecorationColor: 'var(--muted-text)' }),
          }}
        >
          {title}
        </Typography>
        <Typography variant="body2" sx={{ color: 'var(--muted-text)', fontSize: '0.78rem', mt: 0.25, lineHeight: 1.5 }}>
          {status === 'locked' && lockedReason ? lockedReason : description}
        </Typography>
      </Box>

      {status === 'completed' ? (
        <Typography variant="caption" sx={{ color: 'var(--accent-green)', fontWeight: 600, fontSize: '0.72rem' }}>
          Done
        </Typography>
      ) : actionLabel ? (
        actionHref ? (
          <Button
            variant="contained"
            size="small"
            component="a"
            href={actionHref}
            target="_blank"
            rel="noopener noreferrer"
            disabled={status === 'locked'}
            startIcon={actionIcon}
            sx={btnSx}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        ) : (
          <Button
            variant="contained"
            size="small"
            disabled={status === 'locked' || loading}
            startIcon={loading ? <CircularProgress size={14} color="inherit" /> : actionIcon}
            onClick={onAction}
            sx={btnSx}
          >
            {loading ? 'Starting...' : actionLabel}
          </Button>
        )
      ) : null}
    </Box>
  );
}

export default function WelcomeScreen() {
  const { createSession } = useSessionStore();
  const { setPlan, clearPanel, user } = useAgentStore();
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inIframe = isInIframe();
  const isAuthenticated = !!user?.authenticated;
  const isDevUser = user?.username === 'dev';

  const [iframeOrgJoined, setIframeOrgJoined] = useState(() => {
    try { return localStorage.getItem('hf-agent-org-joined') === '1'; } catch { return false; }
  });
  const joinLinkOpened = useRef(false);

  useEffect(() => {
    if (!inIframe) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || !joinLinkOpened.current) return;
      joinLinkOpened.current = false;
      try { localStorage.setItem('hf-agent-org-joined', '1'); } catch { /* ignore */ }
      setIframeOrgJoined(true);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [inIframe]);

  const isOrgMember = inIframe ? iframeOrgJoined : !!user?.orgMember;

  const popupRef = useOrgMembership(isAuthenticated && !isDevUser && !inIframe && !isOrgMember);

  const handleJoinOrg = useCallback(() => {
    if (inIframe) {
      joinLinkOpened.current = true;
      window.open(ORG_JOIN_URL, '_blank', 'noopener,noreferrer');
      return;
    }
    const popup = window.open(ORG_JOIN_URL, 'hf-org-join', 'noopener');
    if (popup) {
      popupRef.current = popup;
    } else {
      window.open(ORG_JOIN_URL, '_blank', 'noopener,noreferrer');
    }
  }, [popupRef, inIframe]);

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
      if (response.status === 401) {
        triggerLogin();
        return;
      }
      if (!response.ok) {
        setError('Failed to create session. Please try again.');
        return;
      }
      const data = await response.json();
      createSession(data.session_id);
      setPlan([]);
      clearPanel();
    } catch {
      // Redirect may throw — ignore
    } finally {
      setIsCreating(false);
    }
  }, [isCreating, createSession, setPlan, clearPanel]);

  const signInStatus: StepStatus = isAuthenticated ? 'completed' : 'active';
  const joinOrgStatus: StepStatus = isOrgMember ? 'completed' : isAuthenticated ? 'active' : 'locked';
  const startStatus: StepStatus = isAuthenticated && isOrgMember ? 'active' : 'locked';

  const spaceHost =
    typeof window !== 'undefined'
      ? window.location.hostname.includes('.hf.space')
        ? window.location.origin
        : 'https://smolagents-ml-intern.hf.space'
      : '';

  return (
    <Box
      sx={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'var(--bg)',
        py: 6,
        px: 2,
      }}
    >
      {/* Brand mark */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3 }}>
        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: ACCENT }} />
        <Typography
          sx={{
            fontSize: '0.72rem',
            fontWeight: 700,
            color: 'var(--muted-text)',
            textTransform: 'uppercase',
            letterSpacing: '0.12em',
          }}
        >
          ML Intern
        </Typography>
      </Box>

      {/* Headline */}
      <Typography
        variant="h3"
        sx={{
          fontWeight: 700,
          color: 'var(--text)',
          mb: 1.5,
          letterSpacing: '-0.03em',
          fontSize: { xs: '1.8rem', sm: '2.2rem', md: '2.6rem' },
          textAlign: 'center',
          lineHeight: 1.15,
        }}
      >
        Your ML research assistant
      </Typography>

      {/* Subtitle */}
      <Typography
        variant="body1"
        sx={{
          color: 'var(--muted-text)',
          maxWidth: 460,
          mb: 1.5,
          lineHeight: 1.7,
          fontSize: '0.92rem',
          textAlign: 'center',
        }}
      >
        Reads papers, finds datasets, writes training scripts, and runs GPU jobs.
        Give it instructions — get a trained model back.
      </Typography>

      {/* Capability tags */}
      <Box sx={{ display: 'flex', gap: 1, mb: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
        {['Papers', 'Datasets', 'Training', 'Evaluation'].map((tag) => (
          <Box
            key={tag}
            sx={{
              px: 1.5,
              py: 0.4,
              borderRadius: '6px',
              bgcolor: 'var(--accent-weak)',
              color: 'var(--accent)',
              fontSize: '0.72rem',
              fontWeight: 600,
              letterSpacing: '0.02em',
            }}
          >
            {tag}
          </Box>
        ))}
      </Box>

      {/* Setup card */}
      <Box
        sx={{
          width: '100%',
          maxWidth: 500,
          bgcolor: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-1)',
        }}
      >
        <Box sx={{ px: 2.5, py: 1.5, borderBottom: '1px solid var(--border)' }}>
          <Typography
            sx={{
              fontSize: '0.7rem',
              fontWeight: 700,
              color: 'var(--muted-text)',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
            }}
          >
            Get started
          </Typography>
        </Box>

        {isDevUser ? (
          <SetupStep
            stepNumber={1}
            title="Launch Session"
            description="Start an AI agent session for ML engineering."
            status="active"
            actionLabel="Start"
            actionIcon={<ArrowForwardIcon sx={{ fontSize: 16 }} />}
            onAction={handleStartSession}
            loading={isCreating}
          />
        ) : inIframe ? (
          <>
            <SetupStep
              stepNumber={1}
              title="Join ML Agent Explorers"
              description="Get access to GPUs, APIs, and Hub resources."
              status={isOrgMember ? 'completed' : 'active'}
              actionLabel="Join"
              actionIcon={<GroupAddIcon sx={{ fontSize: 16 }} />}
              onAction={handleJoinOrg}
            />
            <Box sx={{ borderTop: '1px solid var(--border)' }} />
            <SetupStep
              stepNumber={2}
              title="Open ML Intern"
              description="Open the agent in a full browser tab."
              status={isOrgMember ? 'active' : 'locked'}
              lockedReason="Join the organization first."
              actionLabel="Open"
              actionIcon={<OpenInNewIcon sx={{ fontSize: 16 }} />}
              actionHref={spaceHost}
            />
          </>
        ) : (
          <>
            <SetupStep
              stepNumber={1}
              title="Sign in with Hugging Face"
              description="Authenticate to access GPU resources and model APIs."
              status={signInStatus}
              actionLabel="Sign in"
              actionIcon={<LoginIcon sx={{ fontSize: 16 }} />}
              onAction={() => triggerLogin()}
            />
            <Box sx={{ borderTop: '1px solid var(--border)' }} />
            <SetupStep
              stepNumber={2}
              title="Join ML Agent Explorers"
              description="Get access to GPUs, inference APIs, and Hub resources."
              status={joinOrgStatus}
              lockedReason="Sign in first to continue."
              actionLabel="Join"
              actionIcon={<GroupAddIcon sx={{ fontSize: 16 }} />}
              onAction={handleJoinOrg}
            />
            <Box sx={{ borderTop: '1px solid var(--border)' }} />
            <SetupStep
              stepNumber={3}
              title="Launch Session"
              description="Start an AI agent session for ML engineering."
              status={startStatus}
              lockedReason="Complete the steps above first."
              actionLabel="Start"
              actionIcon={<ArrowForwardIcon sx={{ fontSize: 16 }} />}
              onAction={handleStartSession}
              loading={isCreating}
            />
          </>
        )}
      </Box>

      {isAuthenticated && !isOrgMember && !isDevUser && !inIframe && (
        <Typography
          variant="caption"
          sx={{ mt: 2, color: 'var(--muted-text)', fontSize: '0.72rem', textAlign: 'center' }}
        >
          This page updates automatically when you join the organization.
        </Typography>
      )}

      {error && (
        <Alert
          severity="warning"
          variant="outlined"
          onClose={() => setError(null)}
          sx={{
            mt: 3,
            maxWidth: 400,
            fontSize: '0.8rem',
            borderColor: 'var(--accent)',
            color: 'var(--text)',
          }}
        >
          {error}
        </Alert>
      )}

      <Typography
        variant="caption"
        sx={{ mt: 4, color: 'var(--muted-text)', opacity: 0.4, fontSize: '0.68rem' }}
      >
        Conversations are stored locally in your browser.
      </Typography>
    </Box>
  );
}
