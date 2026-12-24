/**
 * Adventure 窗口状态钩子测试：列表读取、打开冒险与创建冒险。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Adventure, AdventureJob } from '../../../../../../../shared/localLlm/adventure';
import type { LocalLlmApi } from '../apis/localLlmApi';
import { useAdventureWorkspace } from '../hooks/useAdventureWorkspace';

// 构造测试冒险
function makeAdventure(): Adventure {
  return {
    format: 1,
    id: 'adv-1',
    setup: {
      title: 'T',
      genre: '',
      premise: '',
      character: '',
      tone: '',
      length: 'medium',
      choiceCount: 3,
      modelId: null,
      temperature: null,
    },
    nodes: {
      n1: {
        id: 'n1',
        parentId: null,
        input: { kind: 'start' },
        text: 'hello',
        choices: [],
        ended: false,
        changes: { addItems: [], removeItems: [], setStats: [], removeStats: [], addFlags: [], removeFlags: [] },
        state: { inventory: [], stats: {}, flags: [] },
        edited: false,
        rev: 1,
        createdAt: 1,
      },
    },
    rootId: 'n1',
    currentId: 'n1',
    rev: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

// 构造测试任务
function makeJob(id: string): AdventureJob {
  return {
    id,
    adventureId: 'adv-1',
    kind: 'play',
    nodeId: null,
    input: null,
    status: 'writing',
    progress: null,
    text: '',
    resultNodeId: null,
    error: null,
    warnings: [],
    startedAt: 1,
    endedAt: null,
  };
}

// 构造假 API
function makeApi(): LocalLlmApi {
  const adv = makeAdventure();
  return {
    adventureList: jest.fn(async () => [
      {
        id: 'adv-1',
        title: 'T',
        genre: '',
        nodeCount: 1,
        depth: 1,
        ended: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ]),
    adventureGet: jest.fn(async () => adv),
    adventureJobs: jest.fn(async () => [makeJob('job-1')]),
    adventureCreate: jest.fn(async () => adv),
    adventurePlay: jest.fn(async () => makeJob('job-1')),
    adventureRetry: jest.fn(),
    adventureAbort: jest.fn(async () => undefined),
    adventureSetCurrent: jest.fn(async () => ({ id: 'adv-1', rev: 2 })),
    adventureDelete: jest.fn(async () => undefined),
  } as unknown as LocalLlmApi;
}

describe('useAdventureWorkspace', () => {
  it('挂载时读取列表并可打开冒险定位到存档位置', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useAdventureWorkspace(api));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.list).toHaveLength(1);
    await act(async () => {
      await result.current.open('adv-1');
    });
    expect(result.current.adv?.id).toBe('adv-1');
    expect(result.current.position).toBe('n1');
    expect(result.current.job?.id).toBe('job-1');
  });

  it('创建冒险后立即开始开篇', async () => {
    const api = makeApi();
    const { result } = renderHook(() => useAdventureWorkspace(api));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let ok = false;
    await act(async () => {
      ok = await result.current.create({ title: 'T' });
    });
    expect(ok).toBe(true);
    expect(api.adventureCreate).toHaveBeenCalledWith({ title: 'T' });
    expect(api.adventurePlay).toHaveBeenCalledWith({
      adventureId: 'adv-1',
      parentId: null,
      input: { kind: 'start' },
    });
    expect(result.current.job?.id).toBe('job-1');
  });
});
