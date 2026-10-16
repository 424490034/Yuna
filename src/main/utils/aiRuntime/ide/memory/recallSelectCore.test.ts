// info recallSelectCore 单测：启发式确定性精选、LLM 优先与候选过滤、失败熔断冷却与恢复
import {
  createRecallLlmBreaker,
  decideRecallSelection,
  selectHeuristically,
  type RecallCandidate,
} from './recallSelectCore';

/** 固定时间戳（测试确定性） */
const NOW = 1_700_000_000_000;

/** 构造候选（缺省字段给稳定基线；mtime 取 NOW 保证新鲜度满分） */
function makeCandidate(
  filename: string,
  overrides?: Partial<RecallCandidate>,
): RecallCandidate {
  return {
    filename,
    description: '',
    type: 'project',
    mtimeMs: NOW,
    ...overrides,
  };
}

describe('selectHeuristically', () => {
  it('按分数降序、文件名升序稳定排序并截取 topK', () => {
    const candidates = [
      makeCandidate('b.md', { description: 'pnpm 构建' }),
      makeCandidate('a.md', { description: 'pnpm 构建 测试' }),
      makeCandidate('c.md', { description: '无关描述' }),
    ];
    const picked = selectHeuristically(candidates, 'pnpm 构建 测试', 2, NOW);
    expect(picked).toEqual(['a.md', 'b.md']);
  });

  it('低信度（veracity=false）记忆被淘汰过滤', () => {
    const candidates = [
      makeCandidate('bad.md', { description: 'pnpm', veracity: 'false' }),
      makeCandidate('good.md', { description: 'pnpm' }),
    ];
    expect(selectHeuristically(candidates, 'pnpm', 5, NOW)).toEqual(['good.md']);
  });

  it('空候选返回空数组', () => {
    expect(selectHeuristically([], 'q', 5, NOW)).toEqual([]);
  });
});

describe('createRecallLlmBreaker', () => {
  it('初始放行；失败后冷却期内拒绝、到期放行；成功清除冷却', () => {
    const breaker = createRecallLlmBreaker(1_000);
    expect(breaker.shouldAttempt('k', 0)).toBe(true);
    breaker.markFailure('k', 0);
    expect(breaker.shouldAttempt('k', 999)).toBe(false);
    expect(breaker.shouldAttempt('k', 1_000)).toBe(true);
    breaker.markSuccess('k');
    expect(breaker.shouldAttempt('k', 1_001)).toBe(true);
  });

  it('不同键互不影响（A 键熔断不阻塞 B 键放行）', () => {
    const breaker = createRecallLlmBreaker(1_000);
    breaker.markFailure('A', 0);
    expect(breaker.shouldAttempt('A', 500)).toBe(false);
    expect(breaker.shouldAttempt('B', 500)).toBe(true);
    breaker.markSuccess('A');
    expect(breaker.shouldAttempt('A', 500)).toBe(true);
    expect(breaker.shouldAttempt('B', 500)).toBe(true);
  });
});

describe('decideRecallSelection', () => {
  /** 公共入参基线（每次调用返回全新熔断器，隔离用例状态） */
  const baseInput = () => ({
    candidates: [
      makeCandidate('a.md', { description: 'pnpm' }),
      makeCandidate('b.md'),
    ],
    query: 'pnpm',
    topK: 5,
    breaker: createRecallLlmBreaker(60_000),
    breakerKey: 'dir\u0000model',
    now: NOW,
  });

  it('无 LLM 精选实现（未配置辅助模型）直接启发式', async () => {
    const result = await decideRecallSelection({ ...baseInput(), llmSelect: null });
    expect(result).toEqual({ selected: ['a.md', 'b.md'], source: 'heuristic' });
  });

  it('LLM 精选优先：过滤未知文件名并截取 topK（source=llm）', async () => {
    const result = await decideRecallSelection({
      ...baseInput(),
      llmSelect: async () => ['b.md', 'ghost.md', 'a.md'],
    });
    expect(result).toEqual({ selected: ['b.md', 'a.md'], source: 'llm' });
  });

  it('LLM 显式空选回退启发式', async () => {
    const result = await decideRecallSelection({
      ...baseInput(),
      llmSelect: async () => [],
    });
    expect(result.source).toBe('heuristic');
    expect(result.selected).toEqual(['a.md', 'b.md']);
  });

  it('LLM 全部返回未知文件名（过滤后为空）回退启发式', async () => {
    const result = await decideRecallSelection({
      ...baseInput(),
      llmSelect: async () => ['ghost.md'],
    });
    expect(result.source).toBe('heuristic');
  });

  it('LLM 抛异常按失败处理：不抛出、走启发式并进入冷却', async () => {
    const input = baseInput();
    let calls = 0;
    const llmSelect = async () => {
      calls += 1;
      throw new Error('boom');
    };
    const first = await decideRecallSelection({ ...input, llmSelect });
    expect(first.source).toBe('heuristic');
    expect(calls).toBe(1);
    // info 冷却期内（<60s）：不再尝试 LLM
    const second = await decideRecallSelection({ ...input, llmSelect, now: NOW + 59_000 });
    expect(second.source).toBe('heuristic');
    expect(calls).toBe(1);
    // info 冷却结束：恢复尝试
    const third = await decideRecallSelection({ ...input, llmSelect, now: NOW + 61_000 });
    expect(third.source).toBe('heuristic');
    expect(calls).toBe(2);
  });

  it('LLM 超时（null）进入冷却，成功即清除冷却', async () => {
    const input = baseInput();
    let calls = 0;
    let mode: 'fail' | 'ok' = 'fail';
    const llmSelect = async (): Promise<string[] | null> => {
      calls += 1;
      return mode === 'fail' ? null : ['a.md'];
    };
    const first = await decideRecallSelection({ ...input, llmSelect });
    expect(first.source).toBe('heuristic');
    expect(calls).toBe(1);
    // info 冷却结束后成功：source=llm 且冷却被清除（随后立即再调不受冷却影响）
    mode = 'ok';
    const second = await decideRecallSelection({ ...input, llmSelect, now: NOW + 61_000 });
    expect(second).toEqual({ selected: ['a.md'], source: 'llm' });
    expect(calls).toBe(2);
    const third = await decideRecallSelection({ ...input, llmSelect, now: NOW + 61_001 });
    expect(third.source).toBe('llm');
    expect(calls).toBe(3);
  });
});
