// info shareSettledPartReferences 流式优化测试
// info 验证：已稳定的 done parts 保持引用一致性，避免 React 不必要重渲染

import { shareSettledPartReferences } from '../useExecutionOverlay';
import type { YuanMessagePart } from '../../types/parts';

// 构造测试用 part
function makePart(id: string, type: string, overrides: Record<string, unknown> = {}): YuanMessagePart {
  return {
    id,
    type,
    timestamp: Date.now(),
    ...overrides,
  } as YuanMessagePart;
}

describe('shareSettledPartReferences', () => {
  it('应保持相同内容的 done part 引用一致', () => {
    const oldParts = [makePart('1', 'text', { text: 'hello', state: 'done' })];
    const newParts = [makePart('1', 'text', { text: 'hello', state: 'done' })];
    const result = shareSettledPartReferences(oldParts, newParts);
    expect(result[0]).toBe(oldParts[0]);
  });

  it('流式中的 part 应使用新引用', () => {
    const oldParts = [makePart('1', 'text', { text: 'hel', state: 'streaming' })];
    const newParts = [makePart('1', 'text', { text: 'hello', state: 'streaming' })];
    const result = shareSettledPartReferences(oldParts, newParts);
    expect(result[0]).not.toBe(oldParts[0]);
  });

  it('内容变化时即使 done 也应使用新引用', () => {
    const oldParts = [makePart('1', 'text', { text: 'hello', state: 'done' })];
    const newParts = [makePart('1', 'text', { text: 'world', state: 'done' })];
    const result = shareSettledPartReferences(oldParts, newParts);
    expect(result[0]).not.toBe(oldParts[0]);
  });

  it('应处理旧列表中不存在的新 part', () => {
    const oldParts: YuanMessagePart[] = [];
    const newParts = [makePart('1', 'text', { text: 'hello', state: 'done' })];
    const result = shareSettledPartReferences(oldParts, newParts);
    expect(result[0]).toBe(newParts[0]);
  });

  it('应返回新数组实例', () => {
    const oldParts = [makePart('1', 'text', { text: 'hello', state: 'done' })];
    const newParts = [makePart('1', 'text', { text: 'hello', state: 'done' })];
    const result = shareSettledPartReferences(oldParts, newParts);
    expect(result).not.toBe(newParts);
    expect(result).not.toBe(oldParts);
  });
});