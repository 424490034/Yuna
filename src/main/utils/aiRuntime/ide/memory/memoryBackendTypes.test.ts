import {
  createMemoryPromptPreparation,
  currentMemoryPromptGeneration,
  type MemoryBackend,
} from './memoryBackendTypes';

describe('memoryBackendTypes', () => {
  it('createMemoryPromptPreparation：commit 幂等（仅首次成功）', () => {
    const prep = createMemoryPromptPreparation({ context: '记忆片段' });
    expect(prep.context).toBe('记忆片段');
    expect(prep.commit()).toBe(true);
    expect(prep.commit()).toBe(false);
  });

  it('代际递增：新准备开启新代', () => {
    const before = currentMemoryPromptGeneration();
    createMemoryPromptPreparation({});
    const after = currentMemoryPromptGeneration();
    expect(after).toBeGreaterThan(before);
  });

  it('代际门：旧代未提交前被新代取代则提交失败', () => {
    const stale = createMemoryPromptPreparation({ context: 'old' });
    createMemoryPromptPreparation({ context: 'new' });
    expect(stale.commit()).toBe(false);
  });

  it('notice 透传', () => {
    const prep = createMemoryPromptPreparation({
      notice: { content: '变更', details: { bank: 'global' } },
    });
    expect(prep.notice?.content).toBe('变更');
    expect(prep.commit()).toBe(true);
  });

  it('MemoryBackend 类型可结构化实现（类型收窄）', () => {
    const backend: MemoryBackend = {
      id: 'off',
      start: () => undefined,
      buildDeveloperInstructions: async () => undefined,
      clear: async () => undefined,
      enqueue: async () => undefined,
    };
    expect(backend.id).toBe('off');
  });

  it('buildDeveloperInstructions 契约接收 options 对象（含 taskDepth）', async () => {
    const depths: number[] = [];
    const backend: MemoryBackend = {
      id: 'off',
      start: () => undefined,
      buildDeveloperInstructions: async (input) => {
        // info 记录契约透传的子代理深度
        depths.push(input.taskDepth ?? 0);
        return undefined;
      },
      clear: async () => undefined,
      enqueue: async () => undefined,
    };
    await backend.buildDeveloperInstructions({ agentDir: '/agent', cwd: '/ws', taskDepth: 2 });
    expect(depths).toEqual([2]);
  });
});
