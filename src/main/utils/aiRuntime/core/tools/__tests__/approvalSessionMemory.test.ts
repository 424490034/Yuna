// info 会话范围审批记忆单测 — approve-for-session 数据面
// info 覆盖参数模式构造、记忆键命中、会话隔离与会话结束失效

import { describe, expect, it, beforeEach } from '@jest/globals';

import {
  buildApprovalMemoryKey,
  buildApprovalParamPattern,
  clearAllSessionApprovals,
  clearSessionApprovals,
  hasSessionApproval,
  hasSessionApprovalKey,
  markApprovalForSession,
  markApprovalKeyForSession,
} from '../approvalSessionMemory';

describe('buildApprovalParamPattern', () => {
  it('同参数生成同模式（键名排序稳定）', () => {
    const a = buildApprovalParamPattern({ command: 'pnpm test', cwd: '/x' });
    const b = buildApprovalParamPattern({ cwd: '/x', command: 'pnpm test' });
    expect(a).toBe(b);
    expect(a).toContain('command=pnpm test');
    expect(a).toContain('cwd=/x');
  });

  it('异参数生成异模式（值敏感）', () => {
    const a = buildApprovalParamPattern({ command: 'pnpm test' });
    const b = buildApprovalParamPattern({ command: 'pnpm build' });
    expect(a).not.toBe(b);
  });

  it('非法入参回退空模式', () => {
    expect(buildApprovalParamPattern(undefined)).toBe('');
    expect(buildApprovalParamPattern('text')).toBe('');
    expect(buildApprovalParamPattern([1, 2])).toBe('');
  });

  it('对象/数组值稳定序列化并截断', () => {
    const pattern = buildApprovalParamPattern({
      list: [3, 1, 2],
      long: 'x'.repeat(300),
    });
    expect(pattern).toContain('list=[3,1,2]');
    expect(pattern).toContain('…');
    expect(pattern.length).toBeLessThan(400);
  });
});

describe('会话审批记忆', () => {
  beforeEach(() => {
    clearAllSessionApprovals();
  });

  it('记录后同会话同工具同参数命中', () => {
    markApprovalForSession('c1', 'run_command', { command: 'pnpm test' });
    expect(hasSessionApproval('c1', 'run_command', { command: 'pnpm test' })).toBe(true);
    expect(hasSessionApproval('c1', 'run_command', { command: 'pnpm build' })).toBe(false);
  });

  it('跨会话隔离', () => {
    markApprovalForSession('c1', 'run_command', { command: 'pnpm test' });
    expect(hasSessionApproval('c2', 'run_command', { command: 'pnpm test' })).toBe(false);
  });

  it('空工具名或空会话不记录不命中', () => {
    markApprovalForSession('c1', '', { command: 'x' });
    markApprovalForSession('', 'run_command', { command: 'x' });
    expect(hasSessionApproval('c1', '', {})).toBe(false);
    expect(hasSessionApproval('', 'run_command', { command: 'x' })).toBe(false);
  });

  it('键形态与便捷形态互通', () => {
    const key = buildApprovalMemoryKey('mcp__srv_tool', { id: 7 });
    markApprovalKeyForSession('c1', key);
    expect(hasSessionApproval('c1', 'mcp__srv_tool', { id: 7 })).toBe(true);
    expect(hasSessionApprovalKey('c1', key)).toBe(true);
  });

  it('会话结束记忆失效（指定清空）', () => {
    markApprovalForSession('c1', 'run_command', { command: 'pnpm test' });
    markApprovalForSession('c2', 'run_command', { command: 'pnpm test' });
    clearSessionApprovals('c1');
    expect(hasSessionApproval('c1', 'run_command', { command: 'pnpm test' })).toBe(false);
    expect(hasSessionApproval('c2', 'run_command', { command: 'pnpm test' })).toBe(true);
  });

  it('全量清空后全部失效', () => {
    markApprovalForSession('c1', 'run_command', { command: 'pnpm test' });
    clearAllSessionApprovals();
    expect(hasSessionApproval('c1', 'run_command', { command: 'pnpm test' })).toBe(false);
  });
});
