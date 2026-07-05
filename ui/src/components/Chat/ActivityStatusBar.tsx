import { useAgentStore, type ActivityStatus } from '@/store/agentStore';

const TOOL_LABELS: Record<string, string> = {
  sandbox_create: 'Creating sandbox for code development, this might take 1-2 minutes',
  bash: 'Running command in sandbox',
  hf_jobs: 'Running a GPU job, this might take a while',
  hf_repo_files: 'Uploading file',
  hf_repo_git: 'Git operation',
  hf_inspect_dataset: 'Inspecting dataset',
  hf_search: 'Searching',
  plan_tool: 'Planning',
  research: 'Researching',
};

function formatResearchStatus(raw: string): string {
  const s = raw.replace(/^▸\s*/, '');
  const jsonStart = s.indexOf('{');
  const toolName = jsonStart > 0 ? s.slice(0, jsonStart).trim() : s.trim();
  const args: Record<string, string> = {};
  if (jsonStart > 0) {
    const jsonStr = s.slice(jsonStart);
    try {
      const parsed = JSON.parse(jsonStr);
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') args[k] = v;
      }
    } catch {
      for (const m of jsonStr.matchAll(/"(\w+)":\s*"([^"]*)"/g)) {
        args[m[1]] = m[2];
      }
      if (!args.query && !args.arxiv_id) {
        const partial = jsonStr.match(/"(query|arxiv_id)":\s*"([^"]*)/);
        if (partial) args[partial[1]] = partial[2];
      }
    }
  }

  if (toolName === 'github_find_examples') {
    const d = (args.keyword) || (args.repo);
    return d ? `Finding examples: ${d}` : 'Finding examples';
  }
  if (toolName === 'github_read_file') {
    const f = ((args.path) || '').split('/').pop();
    return f ? `Reading ${f}` : 'Reading file';
  }
  if (toolName === 'explore_hf_docs') {
    const d = (args.endpoint) || (args.query);
    return d ? `Exploring docs: ${d}` : 'Exploring docs';
  }
  if (toolName === 'fetch_hf_docs') {
    const p = ((args.url) || '').split('/').pop()?.replace(/\.md$/, '');
    return p ? `Reading docs: ${p}` : 'Fetching docs';
  }
  if (toolName === 'hf_inspect_dataset') {
    return args.dataset ? `Inspecting dataset: ${args.dataset}` : 'Inspecting dataset';
  }
  if (toolName === 'hf_papers') {
    const op = args.operation as string;
    const detail = (args.query) || (args.arxiv_id) || (args.positive_ids);
    const opLabels: Record<string, string> = {
      trending: 'Browsing trending papers', search: 'Searching papers',
      paper_details: 'Reading paper details', read_paper: 'Reading paper',
      citation_graph: 'Tracing citations', snippet_search: 'Searching paper passages',
      recommend: 'Finding similar papers', find_datasets: 'Finding paper datasets',
      find_models: 'Finding paper models', find_collections: 'Finding paper collections',
      find_all_resources: 'Finding paper resources',
    };
    const base = (op && opLabels[op]) || 'Searching papers';
    return detail ? `${base}: ${detail}` : base;
  }
  if (toolName === 'find_hf_api') {
    const d = (args.query) || (args.tag);
    return d ? `Finding API: ${d}` : 'Finding API endpoints';
  }
  if (toolName === 'hf_repo_files') {
    const d = (args.repo_id) || (args.repo);
    return d ? `Reading ${d} files` : 'Reading repo files';
  }
  return 'Researching';
}

function formatErrorStatus(message: string): string {
  if (/OPENROUTER_API_KEY is not set/i.test(message)) {
    return 'OPENROUTER_API_KEY is not set';
  }
  if (/unknown message type:\s*rate_limit_event/i.test(message)) {
    return 'Claude Code is rate limited';
  }
  return message
    .split(/\n|Traceback/i)[0]
    .trim()
    .slice(0, 180) || 'The model request failed';
}

function statusLabel(status: ActivityStatus): string {
  switch (status.type) {
    case 'thinking': return 'Thinking';
    case 'streaming': return 'Writing';
    case 'tool': {
      if (status.toolName === 'research' && status.description) {
        return formatResearchStatus(status.description);
      }
      const base = status.description || TOOL_LABELS[status.toolName] || `Running ${status.toolName}`;
      if (status.toolName === 'bash' && status.description && /install/i.test(status.description)) {
        return `${base} — this can take a few minutes`;
      }
      return base;
    }
    case 'waiting-approval': return 'Waiting for approval';
    case 'waiting-plan-approval': return 'Reviewing plan';
    case 'waiting-subagent-review': return 'Reviewing sub-agent results';
    case 'cancelled': return 'What should the agent do instead?';
    case 'error': return formatErrorStatus(status.message);
    case 'killed': return 'Session killed';
    default: return '';
  }
}

export default function ActivityStatusBar() {
  const activityStatus = useAgentStore(s => s.activityStatus);

  if (activityStatus.type === 'idle') return null;

  const label = statusLabel(activityStatus);
  const isError = activityStatus.type === 'error';

  return (
    <div className="px-2 py-1 min-h-[28px] flex items-center">
      <span
        style={{
          fontSize: '0.72rem',
          fontWeight: isError ? 600 : 500,
          letterSpacing: '0.01em',
          color: isError ? 'var(--accent-red)' : undefined,
          background: isError ? undefined : 'linear-gradient(90deg, var(--muted-text) 30%, var(--accent) 50%, var(--muted-text) 70%)',
          backgroundSize: isError ? undefined : '250% 100%',
          backgroundClip: isError ? undefined : 'text',
          WebkitBackgroundClip: isError ? undefined : 'text',
          WebkitTextFillColor: isError ? undefined : 'transparent',
          animation: isError ? undefined : 'shimmer 4s ease-in-out infinite',
        }}
      >
        {label}{activityStatus.type !== 'cancelled' && activityStatus.type !== 'error' && '...'}
      </span>
    </div>
  );
}
