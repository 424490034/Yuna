/** 将 IDE 现有 AgentSession 数据投影为 DSH UI 插件消费的 subagent projections。 */
import type { AgentSessionState } from '../../hooks/useAgentSession';
import type { AgentSessionSnapshotAgent } from '../../types/agentSessionTypes';
import type { DshIdeSessionEntry } from './sessions/dshSessionScopeTypes';
import { hasSubAgentContent } from '../../utils/subAgentChatProjection';

/** 官方 uiWorkspace.openSession 接受的子代理地址。 */
export interface DshSubagentAddress {
  readonly parentSessionId: string;
  readonly childSessionId: string;
  readonly mode: 'one-shot' | 'continuable' | 'unknown';
}

/** 宿主事件：请求打开 IDE 现有子代理抽屉并定位指定子代理。 */
export const DSH_OPEN_SUBAGENT_SESSION_EVENT = 'yuna:dsh:open-subagent-session';

function isActive(agent: AgentSessionSnapshotAgent): boolean {
  return agent.status === 'running' || agent.status === 'waiting_input';
}

function modeOf(agent: AgentSessionSnapshotAgent): DshSubagentAddress['mode'] {
  return agent.background ? 'continuable' : 'one-shot';
}

function directParent(threadId: string, agent: AgentSessionSnapshotAgent, agents: Record<string, AgentSessionSnapshotAgent>): string {
  return agent.parentAgentId && agents[agent.parentAgentId] ? agent.parentAgentId : threadId;
}

function subagentTiming(agent: AgentSessionSnapshotAgent): Record<string, unknown> {
  const active = isActive(agent);
  return {
    settledMs: Math.max(0, agent.updatedAt - agent.startedAt),
    ...(active ? { active: { since: agent.startedAt, through: agent.updatedAt } } : {}),
    ...(agent.status === 'completed' ? { lastTurnCompleted: true, lastTurnEndedAt: agent.updatedAt } : {}),
  };
}

function childProjection(agent: AgentSessionSnapshotAgent): Record<string, unknown> {
  const mode = modeOf(agent);
  return {
    subagent: mode === 'continuable'
      ? { mode, label: agent.title, seq: 0 }
      : { mode, label: agent.title, seq: 0 },
    subagentTiming: subagentTiming(agent),
  };
}

/** 一次目录同步所需的 projectionValues 与额外子代理 session 行。 */
export interface DshSubagentCatalogProjection {
  readonly projectionValuesBySessionId: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
  readonly entries: readonly DshIdeSessionEntry[];
}

/**
 * 将 IDE AgentSessionState 投影为官方 DSH subagent 数据结构。
 * 不入库、不复制执行器；每次同步只转换当前 IDE 已有快照。
 */
export function createDshSubagentCatalogProjection(
  sessionsByThread: Readonly<Record<string, AgentSessionState | undefined>>,
  cwdBySessionId: ReadonlyMap<string, string>,
): DshSubagentCatalogProjection {
  const catalogs = new Map<string, Array<Record<string, unknown>>>();
  const projectionValues = new Map<string, Record<string, unknown>>();
  const rows: Array<{
    readonly agent: AgentSessionSnapshotAgent;
    readonly parentSessionId: string;
    readonly cwd: string | undefined;
  }> = [];

  for (const [threadId, session] of Object.entries(sessionsByThread)) {
    if (!session) continue;
    const agents = session.agentsById;
    for (const agent of Object.values(agents)) {
      if (agent.id === threadId || !hasSubAgentContent(agent)) continue;
      const mode = modeOf(agent);
      const parentSessionId = directParent(threadId, agent, agents);
      const catalog = catalogs.get(parentSessionId) ?? [];
      catalog.push({
        id: agent.id,
        createdAt: agent.startedAt,
        mode,
        label: agent.title,
        ...(agent.subagentType ? { name: agent.subagentType } : {}),
      });
      catalogs.set(parentSessionId, catalog);

      rows.push({ agent, parentSessionId, cwd: cwdBySessionId.get(parentSessionId) });
    }
  }

  for (const [parentSessionId, catalog] of catalogs) {
    catalog.sort((left, right) => Number(left.createdAt ?? 0) - Number(right.createdAt ?? 0));
    projectionValues.set(parentSessionId, {
      ...(projectionValues.get(parentSessionId) ?? {}),
      subagentCatalog: catalog,
    });
  }

  const entries: DshIdeSessionEntry[] = rows.map(({ agent, cwd }) => ({
    id: agent.id,
    title: agent.title,
    ...(cwd ? { cwd } : {}),
    updatedAt: agent.updatedAt,
    blank: false,
    running: isActive(agent),
    projectionValues: {
      ...childProjection(agent),
      ...(catalogs.has(agent.id) ? { subagentCatalog: catalogs.get(agent.id) } : {}),
    },
  }));

  return {
    projectionValuesBySessionId: projectionValues,
    entries,
  };
}