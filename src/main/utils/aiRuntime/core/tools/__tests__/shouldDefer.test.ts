/**
 * @jest-environment node
 */
// info shouldDefer 单元测试
// info 测试 Token 预算驱动的延迟曝光决策：阈值判断、always 延迟、边界条件

import { shouldDefer } from '../exposition/shouldDefer';
import type { ToolEntry } from '../types';

// info 辅助：创建测试用 ToolEntry
function createEntry(overrides: Partial<ToolEntry> = {}): ToolEntry {
  return {
    name: overrides.name ?? 'test_tool',
    namespace: overrides.namespace ?? 'builtin',
    description: overrides.description ?? 'A test tool for defer exposition',
    defer: overrides.defer ?? 'auto',
    applies: overrides.applies ?? (() => true),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: overrides.tool ?? { execute: async () => 'ok', inputSchema: {} },
  };
}

// info 测试用例 1: auto 工具低于阈值不延迟
describe('shouldDefer 低于阈值', () => {
  it('少量 auto 工具不应被延迟', () => {
    const candidates: ToolEntry[] = [
      createEntry({ name: 'tool_a', defer: 'auto', description: 'A' }),
      createEntry({ name: 'tool_b', defer: 'auto', description: 'B' }),
    ];

    const result = shouldDefer({
      autoCandidates: candidates,
      contextWindow: 32_000,
    });

    // info 仅 2 个工具，远低于阈值和 MIN_AUTO_DEFER_COUNT(5)
    expect(result.size).toBe(0);
  });

  it('auto 工具数量不足 5 时不应延迟', () => {
    const candidates: ToolEntry[] = [];
    // info 创建 4 个 auto 工具（< MIN_AUTO_DEFER_COUNT）
    for (let i = 0; i < 4; i++) {
      const longDesc = 'x'.repeat(500); // info 长描述增加 Token 估算
      candidates.push(createEntry({ name: `tool_${i}`, defer: 'auto', description: longDesc }));
    }

    const result = shouldDefer({
      autoCandidates: candidates,
      contextWindow: 1000, // info 极小窗口 → Token 开销远超阈值
    });

    // info 但工具数 < 5 → 不延迟
    expect(result.size).toBe(0);
  });
});

// info 测试用例 2: auto 工具超阈值时延迟
describe('shouldDefer 超阈值', () => {
  it('充足 auto 工具超出 context window 10% 时应延迟', () => {
    const candidates: ToolEntry[] = [];
    // info 创建 10 个 auto 工具，每个带长描述
    for (let i = 0; i < 10; i++) {
      const longDesc = 'Very long tool description '.repeat(50); // info ~1600 chars each
      candidates.push(createEntry({ name: `tool_${i}`, defer: 'auto', description: longDesc }));
    }

    const result = shouldDefer({
      autoCandidates: candidates,
      contextWindow: 32_000,
    });

    // info 10 个工具 × ~1600 chars ≈ 16000 chars / 4 ≈ 4000 tokens > 3200 (10%)
    // info 且 > 500 meta-tools 开销
    expect(result.size).toBe(10);
  });
});

// info 测试用例 3: always 类工具始终在延迟集合中
describe('shouldDefer always 工具', () => {
  it('always defer 工具无论条件如何都应被延迟', () => {
    const candidates: ToolEntry[] = [
      createEntry({ name: 'always_tool', defer: 'always', description: 'Always deferred' }),
    ];

    const result = shouldDefer({
      autoCandidates: candidates,
      contextWindow: 1_000_000, // info 超大窗口
    });

    expect(result.has('always_tool')).toBe(true);
  });

  it('always + auto 混合时应正确分类', () => {
    const candidates: ToolEntry[] = [
      createEntry({ name: 'always_a', defer: 'always' }),
      createEntry({ name: 'always_b', defer: 'always' }),
      createEntry({ name: 'auto_small', defer: 'auto', description: 'small' }),
    ];

    const result = shouldDefer({
      autoCandidates: candidates,
      contextWindow: 32_000,
    });

    // info always 工具始终延迟
    expect(result.has('always_a')).toBe(true);
    expect(result.has('always_b')).toBe(true);
    // info auto 工具因不足阈值不延迟
    expect(result.has('auto_small')).toBe(false);
  });
});

// info 测试用例 4: 边界条件
describe('shouldDefer 边界条件', () => {
  it('空候选列表应返回空集合', () => {
    const result = shouldDefer({
      autoCandidates: [],
      contextWindow: 32_000,
    });
    expect(result.size).toBe(0);
  });

  it('无 contextWindow 时应使用兜底值', () => {
    const candidates: ToolEntry[] = [];
    for (let i = 0; i < 10; i++) {
      const longDesc = 'x'.repeat(400);
      candidates.push(createEntry({ name: `tool_${i}`, defer: 'auto', description: longDesc }));
    }

    const result = shouldDefer({
      autoCandidates: candidates,
      // info 不提供 contextWindow → 使用 FALLBACK_CONTEXT_WINDOW=32000
    });

    // info 10 × 400 = 4000 chars / 4 ≈ 1000 tokens
    // info 1000 > 3200 (10% of 32000)? No! 1000 < 3200
    // info So this should NOT trigger defer
    expect(result.size).toBe(0);
  });
});
