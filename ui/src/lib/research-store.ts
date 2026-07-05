/**
 * Persist sub-agent state (steps + stats) per session.
 * Survives page refresh so the rolling display isn't lost mid-run.
 */
import type { SubAgentStats } from '@/store/agentStore';

/** Max steps to keep in storage and display. Single source of truth. */
export const RESEARCH_MAX_STEPS = 4;

const STORAGE_KEY = 'cast-subagents';

export type SubAgentRunState = {
  steps: Record<string, string[]>;
  stats: Record<string, SubAgentStats>;
};

type SubAgentMap = Record<string, SubAgentRunState>;

function readAll(): SubAgentMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAll(map: SubAgentMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch { /* quota exceeded — ignore */ }
}

export function saveSubAgents(
  sessionId: string,
  steps: Record<string, string[]>,
  stats: Record<string, SubAgentStats>,
): void {
  const map = readAll();
  map[sessionId] = {
    steps: Object.fromEntries(
      Object.entries(steps).map(([agent, agentSteps]) => [
        agent,
        agentSteps.slice(-RESEARCH_MAX_STEPS),
      ]),
    ),
    stats,
  };
  writeAll(map);
}

export function loadSubAgents(sessionId: string): SubAgentRunState | null {
  const map = readAll();
  return map[sessionId] ?? null;
}

export function clearSubAgents(sessionId: string): void {
  const map = readAll();
  delete map[sessionId];
  writeAll(map);
}

export const saveResearch = saveSubAgents;
export const loadResearch = loadSubAgents;
export const clearResearch = clearSubAgents;
