/**
 * 调试工具动作单测（无会话守卫、路径约束、只读动作集）
 *
 * @jest-environment node
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DEBUG_READONLY_ACTIONS,
  disposeDapSession,
  runDapToolAction,
} from '../dapToolSession';

describe('dapToolSession', () => {
  let workspace: string;

  beforeAll(() => {
    workspace = mkdtempSync(path.join(tmpdir(), 'dap-tool-'));
  });

  afterAll(() => {
    disposeDapSession('thread-guard');
    rmSync(workspace, { recursive: true, force: true });
  });

  it('未启动会话时拒绝后续动作', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'stack_trace',
    });
    expect(result).toContain('没有调试会话');
  });

  it('程序不存在时启动失败', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'launch',
      processApproved: true,
      program: 'missing.py',
    });
    expect(result).toContain('不存在');
  });

  it('程序位于工作区外时拒绝启动', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'launch',
      program: '../outside.py',
    });
    expect(result).toContain('工作区内');
  });

  it('terminate 在无会话时为幂等空操作', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'terminate',
    });
    expect(result).toContain('已终止');
  });

  it('只读动作集覆盖输出与状态读取', () => {
    for (const action of [
      'output',
      'threads',
      'stack_trace',
      'scopes',
      'variables',
      'disassemble',
      'read_memory',
      'loaded_sources',
      'modules',
      'sessions',
    ]) {
      expect(DEBUG_READONLY_ACTIONS.has(action)).toBe(true);
    }
    expect(DEBUG_READONLY_ACTIONS.has('launch')).toBe(false);
    expect(DEBUG_READONLY_ACTIONS.has('evaluate')).toBe(false);
  });
});
