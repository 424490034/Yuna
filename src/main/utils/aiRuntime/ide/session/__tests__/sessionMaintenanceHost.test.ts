/**
 * 会话文件维护单测（扫描 / GC / 续跑规划 / dry-run / 活跃保留）
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { encodeHeaderLine } from '../sessionJsonlCore';
import { runSessionMaintenance, scanSessionStore } from '../sessionMaintenanceHost';
import { createSessionMaintenanceQueue } from '../sessionMaintenanceQueue';
import { resolveViewBreakIndexPath } from '../sessionViewBreakIndex';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { aiLogger } from '../../../../logger';

/** 构造会话文件 */
async function createSession(input: {
  root: string;
  workspace: string;
  threadId: string;
  payloadBytes: number;
  updatedAt?: number;
}): Promise<string> {
  const dir = path.join(input.root, input.workspace);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${input.threadId}.jsonl`);
  const header = encodeHeaderLine({
    threadId: input.threadId,
    workspaceKey: input.workspace,
    title: input.threadId,
    createdAt: 1000,
  });
  const entry = {
    id: `${input.threadId}-m1`,
    parentId: null,
    timestamp: 2000,
    kind: 'message',
    role: 'user',
    content: 'x'.repeat(input.payloadBytes),
  };
  await fs.writeFile(file, `${header}${JSON.stringify(entry)}\n`, 'utf-8');
  if (input.updatedAt !== undefined) {
    const seconds = input.updatedAt / 1000;
    await fs.utimes(file, seconds, seconds);
  }
  return file;
}

describe('会话文件扫描', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuan-session-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('读取体积、修改时间与头部元信息', async () => {
    const file = await createSession({ root, workspace: 'ws', threadId: 't1', payloadBytes: 32, updatedAt: 5000 });
    const scanned = await scanSessionStore(root);
    expect(scanned).toHaveLength(1);
    expect(scanned[0]).toMatchObject({ threadId: 't1', file, active: false });
    expect(scanned[0].sizeBytes).toBeGreaterThan(0);
    expect(scanned[0].meta.title).toBe('t1');
  });

  it('头部损坏时回落文件名', async () => {
    const dir = path.join(root, 'ws');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'broken.jsonl'), 'not-a-header\n', 'utf-8');
    const scanned = await scanSessionStore(root);
    expect(scanned[0].threadId).toBe('broken');
  });

  it('损坏 header 只降级该会话，列表其余会话照常加载并告警', async () => {
    jest.clearAllMocks();
    await createSession({ root, workspace: 'ws', threadId: 'healthy', payloadBytes: 8 });
    const dir = path.join(root, 'ws');
    await fs.writeFile(
      path.join(dir, 'broken.jsonl'),
      `not-a-header\n${JSON.stringify({ id: 'broken-m1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'x' })}\n`,
      'utf-8',
    );
    const scanned = await scanSessionStore(root);
    expect(scanned.map((item) => item.threadId).sort()).toEqual(['broken', 'healthy']);
    expect(aiLogger.warn).toHaveBeenCalledTimes(1);
    const warnText = String((aiLogger.warn as jest.Mock).mock.calls[0]?.[0]);
    expect(warnText).toContain('header');
    expect(warnText).not.toContain('not-a-header');
  });

  it('根目录缺失返回空列表', async () => {
    expect(await scanSessionStore(path.join(root, 'missing'))).toEqual([]);
  });
});

describe('会话维护', () => {
  let root = '';
  const now = 10 * 24 * 60 * 60 * 1000;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuan-session-'));
    await createSession({
      root,
      workspace: 'ws',
      threadId: 'old-large',
      payloadBytes: 500,
      updatedAt: now - 10 * 24 * 60 * 60 * 1000,
    });
    await createSession({ root, workspace: 'ws', threadId: 'new-small', payloadBytes: 10, updatedAt: now });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('体积与年龄双超阈值才进入可清理', async () => {
    const result = await runSessionMaintenance({ root, now, maxSizeBytes: 100, maxAgeMs: 60_000, dryRun: true });
    expect(result.gc.removable).toEqual(['old-large']);
    expect(result.gc.retained).toContain('new-small');
  });

  it('dry-run 不删除文件', async () => {
    const before = await fs.readdir(path.join(root, 'ws'));
    const result = await runSessionMaintenance({ root, now, maxSizeBytes: 100, maxAgeMs: 60_000, dryRun: true });
    expect(result.removed).toEqual([]);
    expect(await fs.readdir(path.join(root, 'ws'))).toEqual(before);
  });

  it('执行后仅删除双超阈值的会话', async () => {
    const result = await runSessionMaintenance({ root, now, maxSizeBytes: 100, maxAgeMs: 60_000 });
    expect(result.removed).toEqual(['old-large']);
    const remaining = await fs.readdir(path.join(root, 'ws'));
    expect(remaining).toEqual(['new-small.jsonl']);
  });

  it('清理会话时同步删除视图破坏索引', async () => {
    const file = path.join(root, 'ws', 'old-large.jsonl');
    const indexPath = resolveViewBreakIndexPath(file);
    await fs.writeFile(indexPath, JSON.stringify({ version: 2, offsets: [] }), 'utf-8');

    const result = await runSessionMaintenance({ root, now, maxSizeBytes: 100, maxAgeMs: 60_000 });

    expect(result.removed).toEqual(['old-large']);
    await expect(fs.access(file)).rejects.toBeDefined();
    await expect(fs.access(indexPath)).rejects.toBeDefined();
  });

  it('活跃线程一律保留', async () => {
    const result = await runSessionMaintenance({
      root,
      now,
      maxSizeBytes: 100,
      maxAgeMs: 60_000,
      isActive: (threadId) => threadId === 'old-large',
    });
    expect(result.removed).toEqual([]);
    expect(result.gc.retained).toContain('old-large');
  });

  it('续跑规划区分活跃与只读', async () => {
    const result = await runSessionMaintenance({
      root,
      now,
      maxSizeBytes: 100,
      maxAgeMs: 10 * 24 * 60 * 60 * 1000,
      dryRun: true,
    });
    expect(result.resume.resumable.map((item) => item.sessionId)).toEqual(['new-small']);
    expect(result.resume.readOnly.map((item) => item.sessionId)).toEqual(['old-large']);
    expect(result.resume.dropped).toEqual([]);
  });

  it('空目录不报错', async () => {
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), 'yuan-session-empty-'));
    try {
      const result = await runSessionMaintenance({ root: empty, now });
      expect(result.scanned).toEqual([]);
      expect(result.removed).toEqual([]);
    } finally {
      await fs.rm(empty, { recursive: true, force: true });
    }
  });

  it('注入串行队列时仍按会话完成全部清理', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 1 });
    const result = await runSessionMaintenance({
      root,
      now,
      maxSizeBytes: 100,
      maxAgeMs: 60_000,
      queue,
    });
    expect(result.removed).toEqual(['old-large']);
    expect(result.errors).toEqual([]);
    expect(result.cancelled).toBe(false);
    queue.dispose();
  });

  it('取消信号中止后台维护并保留会话文件', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runSessionMaintenance({
      root,
      now,
      maxSizeBytes: 100,
      maxAgeMs: 60_000,
      signal: controller.signal,
    });
    expect(result.removed).toEqual([]);
    expect(result.cancelled).toBe(true);
    const remaining = await fs.readdir(path.join(root, 'ws'));
    expect(remaining.sort()).toEqual(['new-small.jsonl', 'old-large.jsonl']);
  });
});
