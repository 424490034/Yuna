/**
 * OVNFS 域写入动作测试 — 默认 worktree、显式 OVNFS、读写列表、路径与大小约束。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dispatchPhase7Runtime } from '../core';

jest.setTimeout(20000);

/** 默认 worktree 测试仓库根 */
let gitRoot = '';
/** 显式 OVNFS 测试根 */
let ovnfsRoot = '';

/** 执行 git 命令 */
function runGit(args: string[]): void {
  execFileSync('git', args, { cwd: gitRoot, stdio: 'ignore' });
}

/** 读取动作数据 */
async function readAction(
  action: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  /** 调度响应 */
  const response = await dispatchPhase7Runtime({ domain: 'ovnfs', action, payload });
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data as Record<string, unknown>;
}

beforeAll(() => {
  gitRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-ovnfs-git-'));
  fs.writeFileSync(path.join(gitRoot, 'seed.txt'), 'seed\n', 'utf8');
  runGit(['init']);
  runGit(['config', 'user.email', 'phase7@example.com']);
  runGit(['config', 'user.name', 'phase7']);
  runGit(['add', '.']);
  runGit(['commit', '-m', 'init']);

  ovnfsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-ovnfs-explicit-'));
  fs.writeFileSync(path.join(ovnfsRoot, 'seed.txt'), 'seed\n', 'utf8');
});

afterAll(() => {
  fs.rmSync(gitRoot, { recursive: true, force: true });
  fs.rmSync(ovnfsRoot, { recursive: true, force: true });
});

describe('ovnfs 域默认后端', () => {
  it('默认准备工作树后端并完成释放', async () => {
    /** 准备结果 */
    const prepared = await readAction('prepare', {
      taskId: 'wt-1',
      mainRoot: gitRoot,
      includeReleased: false,
    });
    expect(prepared.domain).toBe('ovnfs');
    expect(prepared.backend).toBe('worktree');
    expect(prepared.selectionReason).toBe('ovnfs_disabled');

    /** 释放结果 */
    const released = await readAction('release', { taskId: 'wt-1', success: true });
    expect(released.ok).toBe(true);
    expect(released.taskId).toBe('wt-1');
  });
});

describe('ovnfs 域显式 OVNFS 读写', () => {
  it('准备、写入、读取、列举并按策略拒绝越界与超限', async () => {
    /** 准备结果 */
    const prepared = await readAction('prepare', {
      taskId: 'ov-1',
      mainRoot: ovnfsRoot,
      ovnfsAvailable: true,
      policy: {
        enabled: true,
        allowedRoots: [ovnfsRoot],
        accessMode: 'write',
        maxFileSizeBytes: 32,
      },
    });
    expect(prepared.backend).toBe('ovnfs');
    expect(prepared.selectionReason).toBe('ovnfs_enabled');

    /** 写入结果 */
    const written = await readAction('write', {
      taskId: 'ov-1',
      relativePath: 'notes.txt',
      content: 'hello',
    });
    expect(written.ok).toBe(true);
    expect(written.sizeBytes).toBe(5);
    expect(fs.readFileSync(path.join(ovnfsRoot, 'notes.txt'), 'utf8')).toBe('hello');

    /** 读取结果 */
    const read = await readAction('read', { taskId: 'ov-1', relativePath: 'notes.txt' });
    expect(read.ok).toBe(true);
    expect(read.text).toBe('hello');

    /** 列举结果 */
    const listed = await readAction('list', { taskId: 'ov-1' });
    expect(listed.ok).toBe(true);
    expect(
      (listed.entries as Array<{ relativePath: string }>).some(
        (entry) => entry.relativePath === 'notes.txt',
      ),
    ).toBe(true);

    /** 越界写入响应 */
    const escaped = await dispatchPhase7Runtime({
      domain: 'ovnfs',
      action: 'write',
      payload: { taskId: 'ov-1', relativePath: '../escape.txt', content: 'x' },
    });
    expect(escaped).toMatchObject({ ok: false, code: 'denied' });

    /** 超限写入响应 */
    const oversized = await dispatchPhase7Runtime({
      domain: 'ovnfs',
      action: 'write',
      payload: { taskId: 'ov-1', relativePath: 'big.txt', content: 'x'.repeat(64) },
    });
    expect(oversized).toMatchObject({ ok: false, code: 'denied' });

    /** 释放结果 */
    const released = await readAction('release', { taskId: 'ov-1', success: true });
    expect(released.ok).toBe(true);

    /** 释放后读取响应 */
    const afterRelease = await dispatchPhase7Runtime({
      domain: 'ovnfs',
      action: 'read',
      payload: { taskId: 'ov-1', relativePath: 'notes.txt' },
    });
    expect(afterRelease).toMatchObject({ ok: false, code: 'domain-error' });
  });
});

describe('ovnfs 域全量清理', () => {
  it('cleanupAll 回收全部活跃任务', async () => {
    await readAction('prepare', {
      taskId: 'clean-1',
      mainRoot: ovnfsRoot,
      ovnfsAvailable: true,
      policy: { enabled: true, allowedRoots: [ovnfsRoot], accessMode: 'write' },
    });
    await readAction('prepare', {
      taskId: 'clean-2',
      mainRoot: ovnfsRoot,
      ovnfsAvailable: true,
      policy: { enabled: true, allowedRoots: [ovnfsRoot], accessMode: 'write' },
    });

    /** 清理结果 */
    const cleaned = await readAction('cleanupAll', { success: true });
    expect(cleaned).toMatchObject({ ok: true, total: 2, cleaned: 2, failed: 0 });
    expect((cleaned.results as unknown[]).length).toBe(2);
  });
});

describe('ovnfs 域非法输入', () => {
  it('缺少任务标识映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'ovnfs',
      action: 'prepare',
      payload: { mainRoot: ovnfsRoot },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('相对主工作区根映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'ovnfs',
      action: 'prepare',
      payload: { taskId: 'rel-1', mainRoot: 'relative/root' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('写入缺少内容映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'ovnfs',
      action: 'write',
      payload: { taskId: 'ov-1', relativePath: 'notes.txt' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });
});
