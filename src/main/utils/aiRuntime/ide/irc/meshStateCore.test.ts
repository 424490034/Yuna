import type { AgentRef } from '../registry/agentRegistryCore';
import { buildMeshState, resolveMeshMainAgentId } from './meshStateCore';

// info 构造登记项
function ref(input: Partial<AgentRef> & Pick<AgentRef, 'id' | 'kind'>): AgentRef {
  return {
    displayName: input.id,
    parentId: undefined,
    status: 'idle',
    sessionFile: null,
    artifactsDir: null,
    createdAt: 1,
    lastActivity: 1,
    ...input,
  };
}

describe('meshStateCore', () => {
  it('无主代理时返回空状态', () => {
    expect(buildMeshState({ list: () => [] })).toEqual({ sessionFile: null, status: 'unknown', agents: [] });
    expect(resolveMeshMainAgentId({ list: () => [] })).toBeUndefined();
  });

  it('选取最近活动的主代理并公告其会话与状态', () => {
    const registry = {
      list: () => [
        ref({ id: 'thread-old', kind: 'main', lastActivity: 10, sessionFile: '/s/old.jsonl' }),
        ref({ id: 'thread-new', kind: 'main', lastActivity: 20, sessionFile: '/s/new.jsonl', status: 'running' }),
      ],
    };
    expect(resolveMeshMainAgentId(registry)).toBe('thread-new');
    expect(buildMeshState(registry)).toEqual({
      sessionFile: '/s/new.jsonl',
      status: 'running',
      agents: [],
    });
  });

  it('只公告主代理子树内有转录的子代理（隔离同进程其他会话）', () => {
    const registry = {
      list: () => [
        ref({ id: 'thread-a', kind: 'main', lastActivity: 30, sessionFile: '/s/a.jsonl' }),
        ref({ id: 'sub-1', kind: 'sub', parentId: 'thread-a', sessionFile: '/t/a/sub-1.md', artifactsDir: '/t/a' }),
        ref({ id: 'sub-2', kind: 'sub', parentId: 'sub-1', sessionFile: '/t/a/sub-2.md', artifactsDir: '/t/a' }),
        ref({ id: 'sub-no-file', kind: 'sub', parentId: 'thread-a' }),
        ref({ id: 'sub-other', kind: 'sub', parentId: 'thread-b', sessionFile: '/t/b/sub-x.md' }),
        ref({ id: 'advisor-1', kind: 'advisor', parentId: 'thread-a', sessionFile: '/t/a/adv.md' }),
      ],
    };
    expect(buildMeshState(registry).agents.map((agent) => agent.id)).toEqual(['sub-1', 'sub-2']);
  });
});
