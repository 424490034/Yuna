/**
 * recallGateCore 测试 — 任务相关性门控与召回失败暂停
 */
import {
  RECALL_FAILURE_PAUSE_MS,
  RecallFailureGate,
  selectRecallItems,
  taskRelevanceScore,
  taskRelevanceUnits,
} from '../recallGateCore';

describe('taskRelevanceUnits / taskRelevanceScore', () => {
  it('英文按词、中文按双字切分并去重', () => {
    const units = taskRelevanceUnits('pnpm 构建命令是什么');
    expect(units).toEqual(expect.arrayContaining(['pnpm', '构建', '命令']));
    expect(new Set(units).size).toBe(units.length);
  });

  it('相关任务得分高、无关任务为 0', () => {
    const related = taskRelevanceScore('pnpm 构建命令', '项目使用 pnpm run build 构建。');
    expect(related).toBeGreaterThan(0.15);
    expect(taskRelevanceScore('部署凭据 拉取镜像', '项目使用 pnpm run build 构建。')).toBe(0);
  });

  it('查询无词元时视为全部相关', () => {
    expect(taskRelevanceScore('!!!', '任意内容')).toBe(1);
  });
});

describe('selectRecallItems 任务相关性门控', () => {
  const items = [
    { id: 'hit', text: 'pnpm 构建', relevance: 0.9, trust: 0.9, taskRelevance: 0.8, tokens: 100 },
    { id: 'miss', text: '部署镜像', relevance: 0.9, trust: 0.9, taskRelevance: 0, tokens: 100 },
  ];

  it('低相关条目被过滤且不占 token 预算', () => {
    const result = selectRecallItems(items, {
      maxItems: 10,
      maxTokens: 10_000,
      minRelevance: 0.15,
    });
    expect(result.selected.map((item) => item.id)).toEqual(['hit']);
    expect(result.filteredByRelevance).toEqual(['miss']);
  });

  it('未声明任务相关性的条目不受门控影响', () => {
    const result = selectRecallItems(
      [{ id: 'legacy', text: '旧条目', relevance: 0.5, trust: 0.9, tokens: 10 }],
      { minRelevance: 0.5 },
    );
    expect(result.selected.map((item) => item.id)).toEqual(['legacy']);
    expect(result.filteredByRelevance).toEqual([]);
  });
});

describe('RecallFailureGate', () => {
  it('失败后进入暂停，冷却结束前不重试', () => {
    const gate = new RecallFailureGate();
    expect(gate.shouldPause(1_000)).toBe(false);
    const retryAt = gate.markFailure(1_000);
    expect(retryAt).toBe(1_000 + RECALL_FAILURE_PAUSE_MS);
    expect(gate.shouldPause(1_000 + RECALL_FAILURE_PAUSE_MS - 1)).toBe(true);
    expect(gate.shouldPause(1_000 + RECALL_FAILURE_PAUSE_MS)).toBe(false);
  });

  it('reset 清空冷却', () => {
    const gate = new RecallFailureGate();
    gate.markFailure(1_000);
    gate.reset();
    expect(gate.shouldPause(1_000)).toBe(false);
    expect(gate.retryAtMs()).toBe(0);
  });
});
