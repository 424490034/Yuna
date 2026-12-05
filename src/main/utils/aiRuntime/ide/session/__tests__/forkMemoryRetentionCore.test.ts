/**
 * fork 记忆保留起点测试：
 * - fork 边界后只保留后置轮次；
 * - 旧 fork 缺继承边界时安全回退（不误删全部）；
 * - 顶层会话行为不变；
 * - 边界失配/异常数据安全回退。
 */

import { deriveForkMemoryRetentionStart } from '../forkMemoryRetentionCore';

// info 来源会话链：user → assistant（fork 锚点）→ 后续轮次
const messageIds = ['e-u0', 'e-a0', 'e-u1', 'e-a1'];

// info 固定分叉来源
const forkedFrom = { sessionId: 'thread-src', entryId: 'e-a0' };

describe('deriveForkMemoryRetentionStart', () => {
  it('fork 边界后只保留后置轮次', () => {
    const start = deriveForkMemoryRetentionStart({
      forkedFrom,
      inheritedThroughEntryId: 'e-a0',
      messageIds,
    });
    expect(start).toBe(2);
    expect(messageIds.slice(start)).toEqual(['e-u1', 'e-a1']);
  });

  it('旧 fork 缺继承边界时安全回退，不裁剪全部', () => {
    const start = deriveForkMemoryRetentionStart({
      forkedFrom,
      messageIds,
    });
    expect(start).toBe(0);
    expect(messageIds.slice(start)).toEqual(messageIds);
  });

  it('顶层会话无 forkedFrom 时行为不变', () => {
    expect(deriveForkMemoryRetentionStart({ messageIds })).toBe(0);
  });

  it('边界 entry 不在当前消息视图时安全回退', () => {
    const start = deriveForkMemoryRetentionStart({
      forkedFrom,
      inheritedThroughEntryId: 'e-missing',
      messageIds,
    });
    expect(start).toBe(0);
  });

  it('边界为最后一条消息时无后置轮次可保留', () => {
    const start = deriveForkMemoryRetentionStart({
      forkedFrom,
      inheritedThroughEntryId: 'e-a1',
      messageIds,
    });
    expect(start).toBe(messageIds.length);
    expect(messageIds.slice(start)).toEqual([]);
  });

  it('空白边界 id 按无边界安全回退', () => {
    const start = deriveForkMemoryRetentionStart({
      forkedFrom,
      inheritedThroughEntryId: '   ',
      messageIds,
    });
    expect(start).toBe(0);
  });

  it('只有继承边界但无分叉来源时按顶层会话处理', () => {
    const start = deriveForkMemoryRetentionStart({
      inheritedThroughEntryId: 'e-a0',
      messageIds,
    });
    expect(start).toBe(0);
  });
});
