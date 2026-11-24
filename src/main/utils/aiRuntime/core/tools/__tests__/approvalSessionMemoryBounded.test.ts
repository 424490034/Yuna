// info 会话审批记忆有界与摘要单测：键稳定、单会话键数上限、会话数上限、清空失效
import { beforeEach, describe, expect, it } from '@jest/globals';

import {
  MAX_SESSION_APPROVAL_KEYS,
  MAX_SESSION_APPROVAL_SESSIONS,
  buildApprovalMemoryKey,
  clearAllSessionApprovals,
  clearSessionApprovals,
  digestApprovalMemoryKey,
  hasSessionApprovalKey,
  markApprovalKeyForSession,
} from '../approvalSessionMemory';

describe('审批记忆键摘要', () => {
  beforeEach(() => {
    clearAllSessionApprovals();
  });

  it('同工具同参数不同键序摘要稳定且定长', () => {
    const a = buildApprovalMemoryKey('run_command', {
      command: 'pnpm test',
      cwd: '/workspace',
    });
    const b = buildApprovalMemoryKey('run_command', {
      cwd: '/workspace',
      command: 'pnpm test',
    });
    expect(digestApprovalMemoryKey(a)).toBe(digestApprovalMemoryKey(b));
    expect(digestApprovalMemoryKey(a)).toHaveLength(32);
  });

  it('异参数摘要不同', () => {
    const a = buildApprovalMemoryKey('run_command', { command: 'pnpm test' });
    const b = buildApprovalMemoryKey('run_command', { command: 'pnpm build' });
    expect(digestApprovalMemoryKey(a)).not.toBe(digestApprovalMemoryKey(b));
  });

  it('记忆命中不依赖原始键常驻（同键可重复命中）', () => {
    const key = buildApprovalMemoryKey('write', { path: 'src/a.ts' });
    markApprovalKeyForSession('c-digest', key);
    expect(hasSessionApprovalKey('c-digest', key)).toBe(true);
    // info 重复查询保持命中（LRU 刷新不丢失）
    expect(hasSessionApprovalKey('c-digest', key)).toBe(true);
  });
});

describe('审批记忆有界', () => {
  beforeEach(() => {
    clearAllSessionApprovals();
  });

  it('单会话键数超限淘汰最久未用键', () => {
    for (let index = 0; index < MAX_SESSION_APPROVAL_KEYS; index += 1) {
      markApprovalKeyForSession('c-keys', `tool::k${index}`);
    }
    // info 命中 k0 刷新其访问序，最久未用变为 k1
    expect(hasSessionApprovalKey('c-keys', 'tool::k0')).toBe(true);
    markApprovalKeyForSession('c-keys', 'tool::overflow');
    expect(hasSessionApprovalKey('c-keys', 'tool::k0')).toBe(true);
    expect(hasSessionApprovalKey('c-keys', 'tool::k1')).toBe(false);
    expect(hasSessionApprovalKey('c-keys', 'tool::overflow')).toBe(true);
  });

  it('会话数超限淘汰最早访问会话', () => {
    for (let index = 0; index < MAX_SESSION_APPROVAL_SESSIONS; index += 1) {
      markApprovalKeyForSession(`session-${index}`, 'tool::same');
    }
    markApprovalKeyForSession('session-overflow', 'tool::same');
    expect(hasSessionApprovalKey('session-0', 'tool::same')).toBe(false);
    expect(hasSessionApprovalKey('session-overflow', 'tool::same')).toBe(true);
  });

  it('指定会话清空后记忆失效', () => {
    markApprovalKeyForSession('c-clear-a', 'tool::x');
    markApprovalKeyForSession('c-clear-b', 'tool::x');
    clearSessionApprovals('c-clear-a');
    expect(hasSessionApprovalKey('c-clear-a', 'tool::x')).toBe(false);
    expect(hasSessionApprovalKey('c-clear-b', 'tool::x')).toBe(true);
  });
});
