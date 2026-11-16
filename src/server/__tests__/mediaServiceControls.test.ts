/**
 * @jest-environment node
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonMediaTaskStore } from '../core/media';
import type { PersistedMediaTask } from '../core/media';
import { parsePersistedMediaTasks } from '../core/media/taskStore';
import { FakeEngine, Gate, createMediaHarness } from './helpers/mediaHarness';

describe('Headless 媒体任务控制', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'yuna-media-controls-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('暂停后可恢复并完成', async () => {
    const gate = new Gate();
    const engine = new FakeEngine();
    engine.gate = gate;
    const harness = createMediaHarness(root, { engine });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    const paused = await harness.service.pause(task.id);
    expect(paused.status).toBe('paused');
    const settled = await harness.service.waitForCompletion(task.id);
    expect(settled?.status).toBe('paused');
    gate.open();
    const resumed = await harness.service.resume(task.id);
    expect(['queued', 'downloading']).toContain(resumed.status);
    const done = await harness.service.waitForCompletion(task.id);
    expect(done?.status).toBe('completed');
  });

  it('取消任务并清理输出', async () => {
    const gate = new Gate();
    const engine = new FakeEngine();
    engine.gate = gate;
    const harness = createMediaHarness(root, { engine });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    const cancelled = await harness.service.cancel(task.id);
    expect(cancelled.status).toBe('cancelled');
    const settled = await harness.service.waitForCompletion(task.id);
    expect(settled?.status).toBe('cancelled');
    expect(existsSync(settled?.outputPath ?? '')).toBe(false);
  });

  it('失败任务可重试并清理已完成任务', async () => {
    const engine = new FakeEngine();
    engine.failUrl = 's1.ts';
    engine.failures = 100;
    const harness = createMediaHarness(root, { engine });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    const failed = await harness.service.waitForCompletion(task.id);
    expect(failed?.status).toBe('failed');
    expect(harness.service.list({ status: 'failed' })).toHaveLength(1);
    engine.failures = 0;
    const retried = await harness.service.retry(task.id);
    expect(['queued', 'downloading']).toContain(retried.status);
    const done = await harness.service.waitForCompletion(task.id);
    expect(done?.status).toBe('completed');
    expect(harness.service.clearFinished()).toBe(1);
    expect(harness.service.list()).toHaveLength(0);
  });

  it('任务持久化并在重启后恢复', async () => {
    const file = join(root, 'tasks.json');
    const store = createJsonMediaTaskStore(file);
    const harness = createMediaHarness(root, { store });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
    });
    await harness.service.waitForCompletion(task.id);
    await store.flush?.();
    const persisted = parsePersistedMediaTasks(readFileSync(file, 'utf8'));
    expect(persisted[0]?.status).toBe('completed');
    const reloaded = createMediaHarness(root, { store }).service;
    expect(reloaded.get(task.id)?.status).toBe('completed');
    await store.flush?.();
  });

  it('重启时中断任务标记为失败', async () => {
    const file = join(root, 'interrupted.json');

    const store = createJsonMediaTaskStore(file);
    const persisted: PersistedMediaTask = {
      id: 'interrupted-task',
      ownerId: 'operator',
      url: 'https://cdn.example.com/movie.m3u8',
      kind: 'hls',
      dir: root,
      filename: 'movie.mp4',
      outputPath: join(root, 'movie.mp4'),
      status: 'downloading',
      progress: 30,
      downloadedBytes: 100,
      totalBytes: 0,
      durationMs: 4000,
      segmentsTotal: 2,
      segmentsCompleted: 1,
      error: '',
      sourcePage: '',
      createdAt: 1,
      updatedAt: 1,
      completedAt: 0,
      input: { url: 'https://cdn.example.com/movie.m3u8', dir: root },
    };
    await store.save([persisted]);
    await store.flush?.();
    const service = createMediaHarness(root, { store }).service;
    const restored = service.get('interrupted-task');
    expect(restored?.status).toBe('failed');
    expect(restored?.interrupted).toBe(true);
    await store.flush?.();
  });

  it('持久化任务不落盘源站凭据', async () => {
    const file = join(root, 'credentials.json');
    const store = createJsonMediaTaskStore(file);
    const harness = createMediaHarness(root, { store });
    const task = await harness.service.create({
      url: 'https://cdn.example.com/movie.m3u8',
      dir: root,
      headers: { Authorization: 'Bearer source-secret' },
      cookies: [{ name: 'sid', value: 'cookie-secret' }],
    });
    await harness.service.waitForCompletion(task.id);
    await store.flush?.();
    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain('source-secret');
    expect(raw).not.toContain('cookie-secret');
    expect(raw).not.toContain('Authorization');
    expect(raw).not.toContain('sid');
  });
});
