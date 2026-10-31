// info 会话范围审批记忆单测 — approve-for-session 数据面
// info 覆盖参数模式构造、记忆键命中、会话隔离与会话结束失效
// info 另覆盖 URL 归一同键（单斜杠别名收敛）与搜索根键（递归树键/目录键）

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { IdeUrlRouter } from '../../../ide/chat/ideUrlRouterCore';
import type { InternalUrl, ProtocolHandler } from '../../../ide/chat/ideUrlRouterTypes';
import { approvalDirectoryKey, approvalTreeSearchKey } from '../approvalTargets';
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

/** 测试用最小只读 scheme handler（带单斜杠别名） */
function makeAliasHandler(scheme: string): ProtocolHandler {
  return {
    scheme,
    spec: { backing: 'virtual', selectors: 'none', immutable: true, singleSlashAlias: true },
    resolve: async (url: InternalUrl) => ({
      url: String(url),
      content: '',
      contentType: 'text/plain' as const,
    }),
  };
}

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

describe('URL 归一同键', () => {
  beforeEach(() => {
    clearAllSessionApprovals();
    IdeUrlRouter.resetForTests();
    IdeUrlRouter.instance().register(makeAliasHandler('skill'));
  });

  afterEach(() => {
    IdeUrlRouter.resetForTests();
  });

  it('单斜杠别名与规范形态同键命中（approve-for-session 同目标免审批）', () => {
    markApprovalForSession('c1', 'write', { path: 'skill://demo' });
    expect(hasSessionApproval('c1', 'write', { path: 'skill:/demo' })).toBe(true);
  });

  it('未注册 scheme 不归一，保持原文精确匹配', () => {
    markApprovalForSession('c1', 'write', { path: 'unknown://a' });
    expect(hasSessionApproval('c1', 'write', { path: 'unknown://a' })).toBe(true);
    expect(hasSessionApproval('c1', 'write', { path: 'unknown://b' })).toBe(false);
  });

  it('非 URL 路径不受归一影响', () => {
    markApprovalForSession('c1', 'write', { path: 'src/a.ts' });
    expect(hasSessionApproval('c1', 'write', { path: 'src/a.ts' })).toBe(true);
    expect(hasSessionApproval('c1', 'write', { path: 'src/b.ts' })).toBe(false);
  });
});

describe('搜索根键', () => {
  let root: string;

  beforeEach(() => {
    clearAllSessionApprovals();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-session-search-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('grep 同根异写法（相对/绝对）同键命中', () => {
    markApprovalForSession('c1', 'grep', { pattern: 'foo', path: root, cwd: root });
    expect(
      hasSessionApproval('c1', 'grep', { pattern: 'foo', path: '.', cwd: root }),
    ).toBe(true);
  });

  it('grep 递归搜索报树键：与目录粒度键不等（folder grant 不误放行）', () => {
    const treeKey = approvalTreeSearchKey(approvalDirectoryKey(root));
    const folderKey = approvalDirectoryKey(root);
    expect(treeKey).not.toBe(folderKey);
    markApprovalKeyForSession('c1', `grep::path=${folderKey}`);
    expect(hasSessionApproval('c1', 'grep', { pattern: 'foo', path: root, cwd: root })).toBe(false);
  });

  it('glob 非递归模式报目录键、** 模式报树键，两种模式互不命中', () => {
    markApprovalForSession('c1', 'glob', { pattern: '*.ts', path: root, cwd: root });
    expect(hasSessionApproval('c1', 'glob', { pattern: '**/*.ts', path: root, cwd: root })).toBe(false);
  });

  it('不同搜索根不互命中', () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-session-search-b-'));
    try {
      markApprovalForSession('c1', 'grep', { pattern: 'foo', path: root, cwd: root });
      expect(hasSessionApproval('c1', 'grep', { pattern: 'foo', path: other, cwd: root })).toBe(false);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it('非搜索工具的 path 参数不折叠为根键', () => {
    const keyWithRoot = buildApprovalMemoryKey('grep', { pattern: 'x', path: root, cwd: root });
    expect(keyWithRoot).toContain('__approvalRoots');
    const keyPlain = buildApprovalMemoryKey('run_command', { path: root });
    expect(keyPlain).not.toContain('__approvalRoots');
  });
});
