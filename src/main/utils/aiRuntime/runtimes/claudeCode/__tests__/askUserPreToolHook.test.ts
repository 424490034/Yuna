/**
 * @jest-environment node
 */
// info askUserPreToolHook 单元测试
// info 验证 PreToolUse hook 创建和默认行为

import type { IpcMainInvokeEvent } from 'electron';
import { askUserPreToolHook } from '../askUserPreToolHook';

// info 测试组：askUserPreToolHook 创建
describe('askUserPreToolHook', () => {
  // info 测试用例：返回一个函数
  it('返回一个函数', () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'bypassPermissions');
    expect(typeof hook).toBe('function');
  });

  // info 测试用例：默认返回 undefined（放行）
  it('bypassPermissions 下默认返回 undefined', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'bypassPermissions');
    const result = await hook({
      toolName: 'mcp__yuna-tools__read',
      toolInput: { path: '/test' },
    });
    expect(result).toBeUndefined();
  });

  // info 测试用例：auto 模式下也返回 undefined（放行）
  it('auto 模式下返回 undefined', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'auto');
    const result = await hook({
      toolName: 'mcp__yuna-tools__read',
      toolInput: {},
    });
    expect(result).toBeUndefined();
  });
});