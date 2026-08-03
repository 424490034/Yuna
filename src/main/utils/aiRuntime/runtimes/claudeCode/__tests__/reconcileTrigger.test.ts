/**
 * @jest-environment node
 */
// info reconcileTrigger 单元测试
// info 验证配置变更→事件→reconcile 链路

import type { ClaudePermissionMode } from '../normalizeClaudePermissionMode';
import { triggerReconcile } from '../reconcileTrigger';

// info 测试组：triggerReconcile 基本行为
describe('triggerReconcile', () => {
  // info 测试用例：有效参数不抛出异常
  it('有效 sessionId 和 mode 不抛出异常', () => {
    expect(() => {
      triggerReconcile('session-1', 'auto');
    }).not.toThrow();
  });

  // info 测试用例：非法 mode 降级不抛出异常
  it('非法 permission mode 降级不抛出异常', () => {
    expect(() => {
      triggerReconcile('session-1', 'invalid' as ClaudePermissionMode);
    }).not.toThrow();
  });
});