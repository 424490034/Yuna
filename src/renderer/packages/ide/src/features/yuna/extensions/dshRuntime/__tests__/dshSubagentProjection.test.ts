/**
 * @jest-environment jsdom
 */
import type { AgentSessionSnapshotAgent } from '../../../../../../../agent-chat/src/types/agentSessionTypes';
import type { AgentSessionState } from '../../../../../../../agent-chat/src/hooks/useAgentSession';
import { createDshSubagentCatalogProjection, DSH_OPEN_SUBAGENT_SESSION_EVENT } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSubagentProjection';
import { getDshUiWorkspaceService } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshUiWorkspaceService';
import { projectDshSessionList } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionListAdapter';

function agent(id: string, overrides: Partial<AgentSessionSnapshotAgent> = {}): AgentSessionSnapshotAgent {
  return {
    id,
    parentAgentId: null,
    parentToolCallId: '',
    title: id,
    subagentType: 'researcher',
    runProfile: 'full',
    background: true,
    status: 'running',
    lastOutputSummary: '',
    lastInputSummary: '',
    lastResultSummary: '',
    transcriptPath: null,
    startedAt: 100,
    updatedAt: 200,
    closedAt: null,
    contextMode: 'none',
    contextTurns: null,
    childAgentIds: [],
    lastError: null,
    messages: [{ role: 'user', content: 'task' }],
    ...overrides,
  };
}

describe('IDE subagent → DSH projection', () => {
  it('复用 AgentSessionState 生成父目录与子会话 projection，不创建独立子代理实体', () => {
    const child = agent('child-1', { title: '研究任务', background: true, updatedAt: 220 });
    const nested = agent('child-2', {
      title: '嵌套研究', parentAgentId: 'child-1', background: false, status: 'completed', updatedAt: 300,
    });
    const host = agent('thread-1', { title: 'host', messages: [], status: 'running' });
    const session: AgentSessionState = {
      agentsById: { [host.id]: host, [child.id]: child, [nested.id]: nested },
      selectedAgentId: null,
      selectionPinned: false,
      pendingUserInput: null,
      navScopeAgentIds: null,
    };
    const projection = createDshSubagentCatalogProjection(
      { 'thread-1': session },
      new Map([['thread-1', 'D:/workspace']]),
    );
    expect(projection.projectionValuesBySessionId.get('thread-1')).toEqual({
      subagentCatalog: [{
        id: 'child-1',
        createdAt: 100,
        mode: 'continuable',
        label: '研究任务',
        name: 'researcher',
      }],
    });
    expect(projection.entries.map((entry) => entry.id)).toEqual(['child-1', 'child-2']);
    expect(projection.entries[0]).toMatchObject({
      cwd: 'D:/workspace',
      running: true,
      projectionValues: {
        subagent: { mode: 'continuable', label: '研究任务', seq: 0 },
        subagentCatalog: [{ id: 'child-2', mode: 'one-shot', label: '嵌套研究', name: 'researcher' }],
      },
    });
    expect(projection.entries[1]?.projectionValues).toMatchObject({
      subagent: { mode: 'one-shot', label: '嵌套研究', seq: 0 },
      subagentTiming: { lastTurnCompleted: true, lastTurnEndedAt: 300 },
    });
  });

  it('sessions.list 暴露 ready projection，并把地址导航事件送到 IDE 现有子代理抽屉', () => {
    const state = projectDshSessionList({
      ids: [], byId: {}, phase: 'pending', projectionsBySession: {}, items: [],
    }, {
      entries: [{
        id: 'thread-1', title: 'Parent', updatedAt: 1, blank: false, running: true,
        projectionValues: { subagentCatalog: [{ id: 'child-1' }] },
      }],
    }, () => ({ referenceCount: 0, retainedBy: {} }));
    expect(state.projectionsBySession['thread-1']).toEqual({
      state: 'ready',
      values: { subagentCatalog: [{ id: 'child-1' }] },
    });

    const listener = jest.fn();
    window.addEventListener(DSH_OPEN_SUBAGENT_SESSION_EVENT, listener);
    getDshUiWorkspaceService().openSession({
      parentSessionId: 'thread-1',
      childSessionId: 'child-1',
      mode: 'continuable',
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({
      parentSessionId: 'thread-1',
      childSessionId: 'child-1',
      mode: 'continuable',
    });
    window.removeEventListener(DSH_OPEN_SUBAGENT_SESSION_EVENT, listener);
  });
});