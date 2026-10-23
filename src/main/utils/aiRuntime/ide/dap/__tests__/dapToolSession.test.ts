/**
 * 调试会话工具动作单测（无会话守卫、路径约束）
 *
 * @jest-environment node
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { disposeDapSession, runDapToolAction } from '../dapToolSession';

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
      action: 'stack',
    });
    expect(result).toContain('没有调试会话');
  });

  it('程序不存在时启动失败', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'start',
      program: 'missing.py',
    });
    expect(result).toContain('程序不存在');
  });

  it('程序位于工作区外时拒绝启动', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'start',
      program: '../outside.py',
    });
    expect(result).toContain('工作区内');
  });

  it('stop 在无会话时返回错误', async () => {
    const result = await runDapToolAction({
      threadId: 'thread-guard',
      workspaceRoot: workspace,
      action: 'stop',
    });
    expect(result).toContain('没有调试会话');
  });
});
