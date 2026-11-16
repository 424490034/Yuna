/**
 * 记忆召回门控接线测试
 * 覆盖：低可信过滤、相关度排序、条数配额、token 预算截断。
 */

import { applyMemoryRecallGate } from '../memoryRecallGate';
import type { RecallCandidate } from '../recallSelectCore';
import type { RelevantMemoryEntry } from '../relevantMemoryCore';

/** 构造候选（默认高可信项目记忆） */
function candidate(overrides: Partial<RecallCandidate> & { filename: string }): RecallCandidate {
  return {
    description: 'pnpm 构建命令',
    type: 'project',
    mtimeMs: 1_000_000_000,
    trustTier: 'STATED',
    veracity: 'true',
    ...overrides,
  };
}

/** 构造正文条目 */
function entry(name: string, content: string): RelevantMemoryEntry {
  return { name, content, relPath: name, mtimeMs: 1_000_000_000 };
}

describe('applyMemoryRecallGate', () => {
  const now = 1_000_000_000;

  it('声明为 false 的低可信条目被过滤', () => {
    const outcome = applyMemoryRecallGate({
      entries: [entry('high.md', '使用 pnpm 构建'), entry('low.md', '使用 npm 构建')],
      candidates: [
        candidate({ filename: 'high.md' }),
        candidate({ filename: 'low.md', veracity: 'false' }),
      ],
      query: 'pnpm 构建',
      maxItems: 5,
      maxTokens: 10_000,
      now,
    });
    expect(outcome.filteredByTrust).toEqual(['low.md']);
    expect(outcome.entries.map((item) => item.name)).toEqual(['high.md']);
  });

  it('按相关度排序并受条数配额约束', () => {
    const outcome = applyMemoryRecallGate({
      entries: [entry('low.md', 'pnpm 旧版说明'), entry('high.md', 'pnpm 构建命令')],
      candidates: [
        candidate({ filename: 'low.md', description: '旧版 pnpm 主题' }),
        candidate({ filename: 'high.md', description: 'pnpm 构建命令' }),
      ],
      query: 'pnpm 构建',
      maxItems: 1,
      maxTokens: 10_000,
      now,
    });
    expect(outcome.entries.map((item) => item.name)).toEqual(['high.md']);
    expect(outcome.truncatedByCount).toContain('low.md');
  });

  it('与任务无关的低相关条目被过滤且不占预算', () => {
    const outcome = applyMemoryRecallGate({
      entries: [entry('miss.md', '部署镜像到集群'), entry('hit.md', 'pnpm 构建命令')],
      candidates: [
        candidate({ filename: 'miss.md', description: '生产部署流程' }),
        candidate({ filename: 'hit.md', description: 'pnpm 构建命令' }),
      ],
      query: 'pnpm 构建',
      maxItems: 5,
      maxTokens: 10_000,
      now,
    });
    expect(outcome.entries.map((item) => item.name)).toEqual(['hit.md']);
    expect(outcome.filteredByRelevance).toEqual(['miss.md']);
  });

  it('token 超预算的条目被截断', () => {
    const outcome = applyMemoryRecallGate({
      entries: [entry('big.md', `pnpm 构建${'x'.repeat(4000)}`)],
      candidates: [candidate({ filename: 'big.md' })],
      query: 'pnpm 构建',
      maxItems: 5,
      maxTokens: 100,
      now,
    });
    expect(outcome.entries).toHaveLength(0);
    expect(outcome.truncatedByBudget).toEqual(['big.md']);
  });
});
