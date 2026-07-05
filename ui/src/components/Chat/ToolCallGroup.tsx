import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle, WarningCircle, ArrowSquareOut, Hourglass, PaperPlaneRight, ProhibitInset } from 'phosphor-react';
import { useAgentStore } from '@/store/agentStore';
import type { SubAgentStats } from '@/store/agentStore';
import { useLayoutStore } from '@/store/layoutStore';
import { logger } from '@/utils/logger';
import { RESEARCH_MAX_STEPS } from '@/lib/research-store';
import type { UIMessage } from 'ai';

type DynamicToolPart = Extract<UIMessage['parts'][number], { type: 'dynamic-tool' }>;
type ToolPartState = DynamicToolPart['state'];
const SUBAGENT_TOOLS = new Set(['research', 'web_research', 'data_agent']);
const DEFAULT_SUBAGENT_STATS: SubAgentStats = { toolCount: 0, tokenCount: 0, startedAt: null, finalElapsed: null };

function isSubAgentTool(toolName: string): boolean {
  return SUBAGENT_TOOLS.has(toolName);
}

function formatSubAgentName(name: string): string {
  return name.replace(/_/g, ' ');
}

function isCancelledTool(tool: DynamicToolPart): boolean {
  return tool.state === 'output-error' &&
    typeof (tool as Record<string, unknown>).errorText === 'string' &&
    ((tool as Record<string, unknown>).errorText as string).includes('Cancelled by user');
}

interface ToolCallGroupProps {
  tools: DynamicToolPart[];
  approveTools: (approvals: Array<{ tool_call_id: string; approved: boolean; feedback?: string | null; edited_script?: string | null }>) => Promise<boolean>;
}

function useElapsed(startedAt: number | null): number | null {
  const [elapsed, setElapsed] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt === null) { setElapsed(null); return; }
    setElapsed(Math.round((Date.now() - startedAt) / 1000));
    const id = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return elapsed;
}

function formatTokens(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);
}
function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
function researchChipLabel(
  stats: { toolCount: number; tokenCount: number; startedAt: number | null; finalElapsed: number | null },
  liveElapsed: number | null,
): string | null {
  const elapsed = stats.finalElapsed ?? liveElapsed;
  if (elapsed === null && stats.toolCount === 0) return null;
  const parts: string[] = [];
  if (stats.startedAt !== null) parts.push('running');
  if (stats.toolCount > 0) parts.push(`${stats.toolCount} tools`);
  if (stats.tokenCount > 0) parts.push(`${formatTokens(stats.tokenCount)} tokens`);
  if (elapsed !== null) parts.push(formatElapsed(elapsed));
  return parts.join(' · ');
}

function parseStepArgs(step: string): Record<string, string> {
  const jsonStart = step.indexOf('{');
  if (jsonStart < 0) return {};
  const jsonStr = step.slice(jsonStart);
  try {
    const parsed = JSON.parse(jsonStr);
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') result[k] = v;
    }
    return result;
  } catch {
    const result: Record<string, string> = {};
    for (const m of jsonStr.matchAll(/"(\w+)":\s*"([^"]*)"/g)) { result[m[1]] = m[2]; }
    if (Object.keys(result).length === 0 || !result.query) {
      const trunc = jsonStr.match(/"(\w+)":\s*"([^"]+)$/);
      if (trunc && !result[trunc[1]]) result[trunc[1]] = trunc[2];
    }
    return result;
  }
}

function formatResearchStep(raw: string): { label: string } {
  const step = raw.replace(/^▸\s*/, '');
  const args = parseStepArgs(step);
  if (step.startsWith('github_find_examples')) { const d = args.keyword || args.repo; return { label: d ? `Finding examples: ${d}` : 'Finding examples' }; }
  if (step.startsWith('github_read_file')) { const f = (args.path || '').split('/').pop() || args.path; return { label: f ? `Reading ${f}` : 'Reading file' }; }
  if (step.startsWith('explore_hf_docs')) { const d = args.endpoint || args.query; return { label: d ? `Exploring docs: ${d}` : 'Exploring docs' }; }
  if (step.startsWith('fetch_hf_docs')) { const p = (args.url || '').split('/').pop()?.replace(/\.md$/, ''); return { label: p ? `Reading docs: ${p}` : 'Fetching docs' }; }
  if (step.startsWith('hf_inspect_dataset')) { return { label: args.dataset ? `Inspecting dataset: ${args.dataset}` : 'Inspecting dataset' }; }
  if (step.startsWith('hf_papers')) {
    const op = args.operation as string;
    const detail = args.query || args.arxiv_id;
    const opLabels: Record<string, string> = { trending: 'Browsing trending papers', search: 'Searching papers', paper_details: 'Reading paper details', read_paper: 'Reading paper', citation_graph: 'Tracing citations', snippet_search: 'Searching paper snippets', recommend: 'Finding related papers', find_datasets: 'Finding paper datasets', find_models: 'Finding paper models', find_collections: 'Finding paper collections', find_all_resources: 'Finding paper resources' };
    const base = (op && opLabels[op]) || 'Searching papers';
    return { label: detail ? `${base}: ${detail}` : base };
  }
  if (step.startsWith('find_hf_api')) { const d = args.query || args.tag; return { label: d ? `Finding API: ${d}` : 'Finding API endpoints' }; }
  if (step.startsWith('hf_repo_files')) { const r = args.repo_id || args.repo; return { label: r ? `Reading ${r} files` : 'Reading repo files' }; }
  if (step.startsWith('read')) { const f = (args.path || '').split('/').pop(); return { label: f ? `Reading ${f}` : 'Reading file' }; }
  if (step.startsWith('bash')) { const cmd = args.command as string; const short = cmd && cmd.length > 40 ? cmd.slice(0, 40) + '...' : cmd; return { label: short ? `Running: ${short}` : 'Running command' }; }
  return { label: step.replace(/^▸\s*/, '') };
}

function ResearchSteps({ steps, isRunning }: { steps: string[]; isRunning: boolean }) {
  if (!isRunning) return null;
  const visible = steps.slice(-RESEARCH_MAX_STEPS);
  if (visible.length === 0) return null;
  return (
    <div style={{ paddingLeft: 36, paddingRight: 12, paddingBottom: 8, paddingTop: 2 }}>
      {visible.map((step, i) => {
        const { label } = formatResearchStep(step);
        const isLast = i === visible.length - 1;
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' }}>
            {isLast ? (
              <span style={{ width: 10, height: 10, borderRadius: '50%', border: '2px solid var(--accent-yellow)', flexShrink: 0, animation: 'spin 1s linear infinite', display: 'inline-block' }} />
            ) : (
              <CheckCircle size={12} style={{ color: 'var(--muted-text)', flexShrink: 0 }} />
            )}
            <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: '0.68rem', color: isLast ? 'var(--text)' : 'var(--muted-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SubAgentStatusChip({
  stats,
  isDone,
  displayState,
}: {
  stats: SubAgentStats;
  isDone: boolean;
  displayState: ToolPartState | 'output-denied';
}) {
  const liveElapsed = useElapsed(stats.startedAt);
  const label = !isDone
    ? researchChipLabel(stats, liveElapsed)
    : stats.finalElapsed !== null
      ? researchChipLabel({ ...stats, startedAt: null }, null)
      : null;
  if (!label) return null;
  return (
    <span style={{ padding: '2px 6px', borderRadius: 10, fontSize: '0.65rem', fontWeight: 600, background: displayState === 'output-available' ? 'rgba(5,150,105,0.08)' : 'var(--accent-yellow-weak)', color: statusColor(displayState as ToolPartState), letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>
      {label}
    </span>
  );
}

const EMPTY_STEPS: string[] = [];

const HARDWARE_PRICING: Record<string, string> = {
  'cpu-basic': 'free', 'cpu-upgrade': '$0.03/hr', 't4-small': '$0.60/hr', 't4-medium': '$1.00/hr',
  'a10g-small': '$1.05/hr', 'a10g-large': '$3.15/hr', 'a10g-largex2': '$6.30/hr', 'a10g-largex4': '$12.60/hr',
  'a100-large': '$4.13/hr', 'a100x4': '$16.52/hr', 'a100x8': '$33.04/hr', 'l4x1': '$0.80/hr',
  'l4x4': '$3.20/hr', 'l40sx1': '$1.80/hr', 'l40sx4': '$7.20/hr', 'l40sx8': '$14.40/hr',
};
function costLabel(hardware: string): string | null { return HARDWARE_PRICING[hardware] || null; }

function StatusIcon({ state, cancelled, isRejected }: { state: ToolPartState; cancelled?: boolean; isRejected?: boolean }) {
  const style = { flexShrink: 0 };
  if (cancelled || isRejected) return <ProhibitInset size={16} color="var(--muted-text)" style={style} />;
  switch (state) {
    case 'approval-requested': return <Hourglass size={16} color="var(--accent-yellow)" style={style} />;
    case 'approval-responded': return <span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid var(--accent-green)', borderTopColor: 'transparent', animation: 'spin 1s linear infinite', display: 'inline-block', flexShrink: 0 }} />;
    case 'output-available': return <CheckCircle size={16} color="var(--accent-green)" style={style} />;
    case 'output-error': return <WarningCircle size={16} color="var(--accent-red)" style={style} />;
    case 'output-denied': return <ProhibitInset size={16} color="var(--muted-text)" style={style} />;
    default: return <span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid var(--accent-yellow)', borderTopColor: 'transparent', animation: 'spin 1s linear infinite', display: 'inline-block', flexShrink: 0 }} />;
  }
}

function statusLabel(state: ToolPartState): string | null {
  switch (state) {
    case 'approval-requested': return 'awaiting approval';
    case 'approval-responded': return 'approved';
    case 'input-streaming': case 'input-available': return 'running';
    case 'output-denied': return 'denied';
    case 'output-error': return 'error';
    default: return null;
  }
}

function statusColor(state: ToolPartState): string {
  switch (state) {
    case 'approval-requested': return 'var(--accent-yellow)';
    case 'approval-responded': case 'output-available': return 'var(--accent-green)';
    case 'output-error': return 'var(--accent-red)';
    case 'output-denied': return 'var(--muted-text)';
    default: return 'var(--accent-yellow)';
  }
}

function InlineApproval({ toolCallId, toolName, input, scriptLabel, onResolve }: {
  toolCallId: string; toolName: string; input: unknown; scriptLabel: string;
  onResolve: (toolCallId: string, approved: boolean, feedback?: string) => void;
}) {
  const [feedback, setFeedback] = useState('');
  const args = input as Record<string, unknown> | undefined;
  const { setPanel, getEditedScript } = useAgentStore();
  const { setRightPanelOpen, setLeftSidebarOpen } = useLayoutStore();
  const hasEditedScript = !!getEditedScript(toolCallId);

  const handleScriptClick = useCallback(() => {
    if (toolName === 'hf_jobs' && args?.script) {
      const scriptContent = getEditedScript(toolCallId) || String(args.script);
      setPanel({ title: scriptLabel, script: { content: scriptContent, language: 'python' }, parameters: { tool_call_id: toolCallId } }, 'script', true);
      setRightPanelOpen(true); setLeftSidebarOpen(false);
    }
  }, [toolCallId, toolName, args, scriptLabel, setPanel, getEditedScript, setRightPanelOpen, setLeftSidebarOpen]);

  return (
    <div style={{ padding: '12px' }}>
      {toolName === 'sandbox_create' && args && (() => {
        const hw = String(args.hardware || 'cpu-basic');
        const cost = costLabel(hw);
        return (
          <div style={{ marginBottom: 12 }}>
            <p style={{ color: 'var(--muted-text)', fontSize: '0.75rem', margin: '0 0 4px' }}>
              Create a remote dev environment on <strong style={{ color: 'var(--text)' }}>{hw}</strong>
              {cost && <span style={{ color: cost === 'free' ? 'var(--accent-green)' : 'var(--accent-yellow)', fontWeight: 500 }}> ({cost})</span>}
              {!!args.private && <span style={{ color: 'var(--muted-text)' }}> (private)</span>}
            </p>
            <p style={{ color: 'var(--muted-text)', fontSize: '0.7rem', margin: 0, opacity: 0.7 }}>
              Creates a temporary HF Space to develop and test scripts before running jobs. Takes 1-2 min to start.
            </p>
          </div>
        );
      })()}

      {toolName === 'hf_jobs' && args && (() => {
        const hw = String(args.hardware_flavor || 'cpu-basic');
        const cost = costLabel(hw);
        return (
          <div style={{ marginBottom: 12 }}>
            <p style={{ color: 'var(--muted-text)', fontSize: '0.75rem', margin: '0 0 8px' }}>
              Execute <strong style={{ color: 'var(--accent-yellow)' }}>{scriptLabel.replace('Script', 'Job')}</strong> on{' '}
              <strong style={{ color: 'var(--text)' }}>{hw}</strong>
              {cost && <span style={{ color: cost === 'free' ? 'var(--accent-green)' : 'var(--accent-yellow)', fontWeight: 500 }}> ({cost})</span>}
              {!!args.timeout && <> for up to <strong style={{ color: 'var(--text)' }}>{String(args.timeout)}</strong></>}
            </p>
            {typeof args.script === 'string' && args.script && (
              <div onClick={handleScriptClick} style={{ marginTop: 4, padding: 12, background: 'var(--code-panel-bg)', border: '1px solid var(--tool-border)', borderRadius: 8, cursor: 'pointer', transition: 'border-color 0.15s' }}>
                <pre style={{ margin: 0, fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontSize: '0.7rem', lineHeight: 1.5, color: 'var(--text)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                  {String(args.script).trim()}
                </pre>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 8, fontSize: '0.65rem', color: 'var(--muted-text)' }}>Click to view & edit</span>
              </div>
            )}
          </div>
        );
      })()}

      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input
          type="text"
          placeholder="Feedback (optional)"
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          style={{ flex: 1, background: 'var(--hover-bg)', border: '1px solid var(--tool-border)', borderRadius: 6, padding: '4px 8px', fontSize: '0.8rem', color: 'var(--text)', fontFamily: 'inherit', outline: 'none' }}
        />
        <button
          onClick={() => onResolve(toolCallId, false, feedback || 'Rejected by user')}
          disabled={!feedback}
          style={{ color: 'var(--accent-red)', border: '1px solid var(--tool-border)', borderRadius: 6, padding: '4px 8px', background: 'transparent', cursor: feedback ? 'pointer' : 'not-allowed', opacity: feedback ? 1 : 0.3, display: 'flex', alignItems: 'center' }}
        >
          <PaperPlaneRight size={14} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          onClick={() => onResolve(toolCallId, false, feedback || 'Rejected by user')}
          style={{ flex: 1, textAlign: 'center', border: '1px solid var(--tool-border)', color: 'var(--accent-red)', fontSize: '0.75rem', padding: '6px', borderRadius: 8, background: 'transparent', cursor: 'pointer' }}
        >
          Reject
        </button>
        <button
          onClick={() => onResolve(toolCallId, true)}
          style={{ flex: 1, textAlign: 'center', border: hasEditedScript ? '1px solid var(--accent-green)' : '1px solid var(--tool-border)', color: 'var(--accent-green)', fontSize: '0.75rem', padding: '6px', borderRadius: 8, background: hasEditedScript ? 'rgba(5,150,105,0.06)' : 'transparent', cursor: 'pointer' }}
        >
          {hasEditedScript ? 'Approve (edited)' : 'Approve'}
        </button>
      </div>
    </div>
  );
}

export default function ToolCallGroup({ tools, approveTools }: ToolCallGroupProps) {
  const { setPanel, lockPanel, getJobUrl, getEditedScript, setJobStatus, getJobStatus, setToolError, getToolError, setToolRejected, getToolRejected } = useAgentStore();
  const subagentSteps = useAgentStore(s => {
    const activeId = s.activeSessionId;
    return activeId ? (s.sessionStates[activeId]?.subagentSteps) : undefined;
  }) ?? {};
  const subagentStats = useAgentStore(s => {
    const activeId = s.activeSessionId;
    return activeId ? s.sessionStates[activeId]?.subagentStats : undefined;
  }) ?? {};
  const isProcessing = useAgentStore(s => s.isProcessing);
  const { setRightPanelOpen, setLeftSidebarOpen } = useLayoutStore();

  const pendingTools = useMemo(() => tools.filter(t => t.state === 'approval-requested'), [tools]);
  const [decisions, setDecisions] = useState<Record<string, { approved: boolean; feedback?: string }>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const submittedIdsRef = useRef<Set<string>>(new Set());
  const [lockedToolId, setLockedToolId] = useState<string | null>(null);

  useEffect(() => {
    if (!isSubmitting || pendingTools.length === 0) return;
    const hasNewPending = pendingTools.some(t => !submittedIdsRef.current.has(t.toolCallId));
    if (hasNewPending) { submittingRef.current = false; setIsSubmitting(false); setDecisions({}); }
  }, [pendingTools, isSubmitting]);

  useEffect(() => {
    const pendingIds = new Set(pendingTools.map(t => t.toolCallId));
    const decisionIds = Object.keys(decisions);
    const hasStale = decisionIds.some(id => !pendingIds.has(id));
    if (hasStale) {
      setDecisions(prev => { const cleaned = { ...prev }; for (const id of decisionIds) { if (!pendingIds.has(id)) delete cleaned[id]; } return cleaned; });
    }
  }, [pendingTools, decisions]);

  useEffect(() => {
    for (const tool of tools) {
      if (tool.state === 'output-error' && !getToolError(tool.toolCallId)) setToolError(tool.toolCallId, true);
    }
  }, [tools, setToolError, getToolError]);

  const { scriptLabelMap, toolDisplayMap } = useMemo(() => {
    const hfJobs = tools.filter(t => t.toolName === 'hf_jobs' && (t.input as Record<string, unknown>)?.script);
    const scriptMap: Record<string, string> = {};
    const displayMap: Record<string, string> = {};
    for (let i = 0; i < hfJobs.length; i++) {
      const id = hfJobs[i].toolCallId;
      scriptMap[id] = hfJobs.length > 1 ? `Script ${i + 1}` : 'Script';
      displayMap[id] = hfJobs.length > 1 ? `hf_jobs #${i + 1}` : 'hf_jobs';
    }
    for (const t of tools) { if (isSubAgentTool(t.toolName)) displayMap[t.toolCallId] = formatSubAgentName(t.toolName); }
    return { scriptLabelMap: scriptMap, toolDisplayMap: displayMap };
  }, [tools]);

  const sendBatch = useCallback(async (batch: Record<string, { approved: boolean; feedback?: string }>) => {
    if (submittingRef.current) return;
    submittingRef.current = true; setIsSubmitting(true);
    const approvals = Object.entries(batch).map(([toolCallId, d]) => {
      const editedScript = d.approved ? (getEditedScript(toolCallId) ?? null) : null;
      if (editedScript) logger.log(`Sending edited script for ${toolCallId} (${editedScript.length} chars)`);
      if (!d.approved) setToolRejected(toolCallId, true);
      return { tool_call_id: toolCallId, approved: d.approved, feedback: d.approved ? null : (d.feedback || 'Rejected by user'), edited_script: editedScript };
    });
    const ok = await approveTools(approvals);
    if (ok) { for (const a of approvals) submittedIdsRef.current.add(a.tool_call_id); lockPanel(); }
    else { logger.error('Batch approval failed'); submittingRef.current = false; setIsSubmitting(false); }
  }, [approveTools, lockPanel, getEditedScript, setToolRejected]);

  const handleApproveAll = useCallback(() => { const batch: Record<string, { approved: boolean }> = {}; for (const t of pendingTools) batch[t.toolCallId] = { approved: true }; sendBatch(batch); }, [pendingTools, sendBatch]);
  const handleRejectAll = useCallback(() => { const batch: Record<string, { approved: boolean }> = {}; for (const t of pendingTools) batch[t.toolCallId] = { approved: false }; sendBatch(batch); }, [pendingTools, sendBatch]);
  const handleIndividualDecision = useCallback((toolCallId: string, approved: boolean, feedback?: string) => {
    setDecisions(prev => { const next = { ...prev, [toolCallId]: { approved, feedback } }; if (pendingTools.every(t => next[t.toolCallId])) { queueMicrotask(() => sendBatch(next)); } return next; });
  }, [pendingTools, sendBatch]);
  const undoDecision = useCallback((toolCallId: string) => { setDecisions(prev => { const next = { ...prev }; delete next[toolCallId]; return next; }); }, []);

  const showToolPanel = useCallback((tool: DynamicToolPart) => {
    const args = tool.input as Record<string, unknown> | undefined;
    const displayName = toolDisplayMap[tool.toolCallId] || tool.toolName;
    if (tool.toolName === 'hf_jobs' && args?.script) {
      const jobOutput = tool.output ?? (tool.state === 'output-error' ? (tool as Record<string, unknown>).errorText : undefined);
      const hasOutput = (tool.state === 'output-available' || tool.state === 'output-error') && jobOutput;
      const scriptContent = getEditedScript(tool.toolCallId) || String(args.script);
      setPanel({ title: displayName, script: { content: scriptContent, language: 'python' }, ...(hasOutput ? { output: { content: String(jobOutput), language: 'markdown' } } : {}), parameters: { tool_call_id: tool.toolCallId } }, hasOutput ? 'output' : 'script');
      setRightPanelOpen(true); setLeftSidebarOpen(false); return;
    }
    const inputSection = args ? { content: JSON.stringify(args, null, 2), language: 'json' } : undefined;
    const outputText = tool.output ?? (tool.state === 'output-error' ? (tool as Record<string, unknown>).errorText : undefined);
    const hasCompleted = tool.state === 'output-available' || tool.state === 'output-error' || tool.state === 'output-denied';
    if (outputText) {
      let language = 'text';
      const content = String(outputText);
      if (content.trim().startsWith('{') || content.trim().startsWith('[')) language = 'json';
      else if (content.includes('```')) language = 'markdown';
      setPanel({ title: displayName, output: { content, language }, input: inputSection }, 'output'); setRightPanelOpen(true);
    } else if (tool.state === 'output-error') {
      setPanel({ title: displayName, output: { content: `Tool \`${tool.toolName}\` returned an error with no output message.`, language: 'markdown' }, input: inputSection }, 'output'); setRightPanelOpen(true);
    } else if (hasCompleted && args) {
      setPanel({ title: displayName, output: { content: JSON.stringify(args, null, 2), language: 'json' }, input: inputSection }, 'output'); setRightPanelOpen(true);
    } else if (args) {
      const msgs = ['Crunching numbers and herding tensors...', 'Teaching the model some new tricks...', 'Consulting the GPU oracle...', 'Wrangling data into submission...', 'Brewing a fresh batch of predictions...', 'Negotiating with the transformer heads...', 'Polishing the attention weights...', 'Aligning the embedding stars...'];
      setPanel({ title: displayName, output: { content: msgs[Math.floor(Math.random() * msgs.length)], language: 'text' }, input: inputSection }, 'output'); setRightPanelOpen(true);
    }
  }, [toolDisplayMap, setPanel, getEditedScript, setRightPanelOpen, setLeftSidebarOpen]);

  const handleClick = useCallback((tool: DynamicToolPart) => {
    if (lockedToolId === tool.toolCallId) { setLockedToolId(null); return; }
    setLockedToolId(tool.toolCallId); showToolPanel(tool);
  }, [lockedToolId, showToolPanel]);

  const activeToolIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lockedToolId !== null) return;
    const runningTool = tools.slice().reverse().find(t => t.state === 'input-available' || t.state === 'input-streaming' || t.state === 'approval-responded');
    if (runningTool) { activeToolIdRef.current = runningTool.toolCallId; showToolPanel(runningTool); }
    else if (activeToolIdRef.current) {
      const completedTool = tools.find(t => t.toolCallId === activeToolIdRef.current);
      if (completedTool && (completedTool.state === 'output-available' || completedTool.state === 'output-error')) showToolPanel(completedTool);
    }
  }, [tools, lockedToolId, showToolPanel]);

  function parseJobMeta(output: unknown): { jobUrl?: string; jobStatus?: string } {
    if (typeof output !== 'string') return {};
    const urlMatch = output.match(/\*\*View at:\*\*\s*(https:\/\/[^\s\n]+)/);
    const statusMatch = output.match(/\*\*Final Status:\*\*\s*([^\n]+)/);
    return { jobUrl: urlMatch?.[1], jobStatus: statusMatch?.[1]?.trim() };
  }

  const decidedCount = pendingTools.filter(t => decisions[t.toolCallId]).length;

  return (
    <div style={{ borderRadius: 10, background: 'var(--tool-bg)', overflow: 'hidden', margin: '8px 0' }}>
      {pendingTools.length > 1 && !isSubmitting && decidedCount === 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px' }}>
          <span style={{ fontSize: '0.72rem', color: 'var(--muted-text)', marginRight: 'auto', whiteSpace: 'nowrap' }}>
            {pendingTools.length} tools pending
          </span>
          <button onClick={handleRejectAll} style={{ color: 'var(--accent-red)', border: '1px solid var(--tool-border)', fontSize: '0.72rem', padding: '4px 12px', borderRadius: 8, background: 'transparent', cursor: 'pointer' }}>Reject all</button>
          <button onClick={handleApproveAll} style={{ color: 'var(--accent-green)', border: '1px solid var(--accent-green)', fontSize: '0.72rem', fontWeight: 600, padding: '4px 12px', borderRadius: 8, background: 'transparent', cursor: 'pointer' }}>
            Approve all{pendingTools.length > 1 ? ` (${pendingTools.length})` : ''}
          </button>
        </div>
      )}

      <div>
        {tools.map((tool) => {
          const state = tool.state;
          const isPending = state === 'approval-requested';
          const clickable = state === 'output-available' || state === 'output-error' || !!tool.input || (!isProcessing && (state === 'input-available' || state === 'input-streaming'));
          const localDecision = decisions[tool.toolCallId];
          const cancelled = isCancelledTool(tool);
          const persistedError = getToolError(tool.toolCallId);
          const persistedRejection = getToolRejected(tool.toolCallId);
          const stale = !isProcessing && (state === 'input-available' || state === 'input-streaming');
          const displayState = stale ? 'output-available' : isPending && localDecision ? (localDecision.approved ? 'input-available' : 'output-denied') : state;
          const isRejected = displayState === 'output-denied' || persistedRejection;
          const hasError = (persistedError || state === 'output-error') && !isRejected;
          const label = cancelled ? 'cancelled' : isRejected ? 'rejected' : hasError ? 'error' : statusLabel(displayState as ToolPartState);

          const jobUrlFromStore = tool.toolName === 'hf_jobs' ? getJobUrl(tool.toolCallId) : undefined;
          const jobStatusFromStore = tool.toolName === 'hf_jobs' ? getJobStatus(tool.toolCallId) : undefined;
          const jobMetaFromOutput = tool.toolName === 'hf_jobs' && (tool.output || (tool as Record<string, unknown>).errorText) ? parseJobMeta(tool.output ?? (tool as Record<string, unknown>).errorText) : {};
          if (tool.toolName === 'hf_jobs' && jobMetaFromOutput.jobStatus && !jobStatusFromStore) setJobStatus(tool.toolCallId, jobMetaFromOutput.jobStatus);
          const jobMeta = { jobUrl: jobUrlFromStore || jobMetaFromOutput.jobUrl, jobStatus: jobStatusFromStore || jobMetaFromOutput.jobStatus };

          const jobFailed = jobMeta.jobStatus && ['ERROR', 'FAILED', 'CANCELLED'].includes(jobMeta.jobStatus);
          const jobCompleted = jobMeta.jobStatus === 'COMPLETED';

          return (
            <div key={tool.toolCallId}>
              <div
                onClick={() => !isPending && handleClick(tool)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
                  cursor: isPending ? 'default' : clickable ? 'pointer' : 'default',
                  background: lockedToolId === tool.toolCallId ? 'var(--hover-bg)' : 'transparent',
                  borderLeft: lockedToolId === tool.toolCallId ? '3px solid var(--accent-yellow)' : '3px solid transparent',
                  transition: 'background-color 0.15s',
                }}
              >
                <StatusIcon
                  cancelled={cancelled}
                  isRejected={isRejected}
                  state={hasError ? 'output-error' : (tool.toolName === 'hf_jobs' && jobFailed ? 'output-error' : displayState as ToolPartState)}
                />

                <span style={{ fontFamily: '"JetBrains Mono", ui-monospace, monospace', fontWeight: 600, fontSize: '0.875rem', color: 'var(--text)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {toolDisplayMap[tool.toolCallId] || tool.toolName}
                </span>

                {(() => {
                  const isSubAgent = isSubAgentTool(tool.toolName);
                  if (isSubAgent && !(cancelled || isRejected || hasError)) {
                    return (
                      <SubAgentStatusChip
                        stats={subagentStats[tool.toolName] ?? DEFAULT_SUBAGENT_STATS}
                        isDone={state === 'output-available' || state === 'output-error' || state === 'output-denied'}
                        displayState={displayState as ToolPartState | 'output-denied'}
                      />
                    );
                  }
                  const chipLabel = label;
                  if (!chipLabel || (tool.toolName === 'hf_jobs' && jobMeta.jobStatus)) return null;
                  const chipBg = (cancelled || isRejected) ? 'var(--hover-bg)' : hasError ? 'rgba(220,38,38,0.08)' : 'var(--accent-yellow-weak)';
                  const chipColor = (cancelled || isRejected) ? 'var(--muted-text)' : hasError ? 'var(--accent-red)' : statusColor(displayState as ToolPartState);
                  return (
                    <span style={{ padding: '2px 6px', borderRadius: 10, fontSize: '0.65rem', fontWeight: 600, background: chipBg, color: chipColor, letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>
                      {chipLabel}
                    </span>
                  );
                })()}

                {tool.toolName === 'hf_jobs' && jobMeta.jobStatus && (
                  <span style={{ padding: '2px 6px', borderRadius: 10, fontSize: '0.65rem', fontWeight: 600, background: jobCompleted ? 'rgba(47,204,113,0.12)' : jobFailed ? 'rgba(224,90,79,0.12)' : 'rgba(255,193,59,0.12)', color: jobCompleted ? 'var(--accent-green)' : jobFailed ? 'var(--accent-red)' : 'var(--accent-yellow)', letterSpacing: '0.03em' }}>
                    {jobMeta.jobStatus}
                  </span>
                )}

                {tool.toolName === 'hf_jobs' && jobMeta.jobUrl && (
                  <a href={jobMeta.jobUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-yellow)', fontSize: '0.68rem', textDecoration: 'none', marginLeft: 4 }}>
                    <ArrowSquareOut size={12} />
                    View on HF
                  </a>
                )}

                {clickable && !isPending && <ArrowSquareOut size={14} style={{ color: 'var(--muted-text)', opacity: 0.6, flexShrink: 0 }} />}
              </div>

              {isSubAgentTool(tool.toolName) && !cancelled && state !== 'output-available' && state !== 'output-error' && state !== 'output-denied' && (
                <ResearchSteps
                  steps={subagentSteps[tool.toolName] ?? EMPTY_STEPS}
                  isRunning={(subagentStats[tool.toolName] ?? DEFAULT_SUBAGENT_STATS).startedAt !== null}
                />
              )}

              {isPending && !localDecision && !isSubmitting && (
                <InlineApproval toolCallId={tool.toolCallId} toolName={tool.toolName} input={tool.input} scriptLabel={scriptLabelMap[tool.toolCallId] || 'Script'} onResolve={handleIndividualDecision} />
              )}

              {isPending && localDecision && !isSubmitting && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 12px' }}>
                  <span style={{ fontSize: '0.72rem', color: 'var(--muted-text)' }}>
                    {localDecision.approved ? 'Marked for approval' : `Marked for rejection${localDecision.feedback ? `: ${localDecision.feedback}` : ''}`}
                  </span>
                  <button onClick={() => undoDecision(tool.toolCallId)} style={{ fontSize: '0.7rem', color: 'var(--muted-text)', background: 'transparent', border: 'none', cursor: 'pointer', padding: '0 4px' }}>
                    Undo
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
