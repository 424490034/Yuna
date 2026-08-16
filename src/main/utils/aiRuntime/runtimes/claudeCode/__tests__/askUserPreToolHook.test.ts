/**
 * @jest-environment node
 */
// info askUserPreToolHook 单元测试
// info 验证 PreToolUse hook 创建、bypassPermissions/auto 模式拦截 AskUserQuestion、其余模式放行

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

  // info 测试用例：bypassPermissions 模式下拦截 AskUserQuestion
  it('bypassPermissions 下拒绝 AskUserQuestion', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'bypassPermissions');
    const result = await hook({
      toolName: 'AskUserQuestion',
      toolInput: { questions: [{ question: '继续吗?' }] },
    });
    expect(result?.continue).toBe(false);
    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain(
      '自动化权限模式',
    );
  });

  // info 测试用例：auto 模式下拦截 AskUserQuestion
  it('auto 模式下拒绝 AskUserQuestion', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'auto');
    const result = await hook({
      toolName: 'AskUserQuestion',
      toolInput: { questions: [{ question: '继续吗?' }] },
    });
    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  // info 测试用例：bypassPermissions 下普通工具仍放行
  it('bypassPermissions 下普通工具放行', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'bypassPermissions');
    const result = await hook({
      toolName: 'mcp__yuna-tools__read',
      toolInput: { path: '/test' },
    });
    expect(result).toBeUndefined();
  });

  // info 测试用例：default 模式放行 AskUserQuestion（交由审批系统处理）
  it('default 模式放行 AskUserQuestion', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'default');
    const result = await hook({
      toolName: 'AskUserQuestion',
      toolInput: {},
    });
    expect(result).toBeUndefined();
  });

  // info 测试用例：plan 模式放行 AskUserQuestion
  it('plan 模式放行 AskUserQuestion', async () => {
    const mockEvent = {} as IpcMainInvokeEvent;
    const hook = askUserPreToolHook(mockEvent, 'plan');
    const result = await hook({
      toolName: 'AskUserQuestion',
      toolInput: {},
    });
    expect(result).toBeUndefined();
  });
});
