/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonMediaTaskStore } from '../core/media';
import { parsePersistedMediaTasks } from '../core/media/taskStore';
import {
  OPERATOR_PRINCIPAL_ID,
  type Principal,
} from '../auth/principal';
import type { Role } from '../auth/roles';
import { createMediaHarness } from './helpers/mediaHarness';

/**
 * 创建测试身份
 * @param id 身份标识
 * @param roles 角色列表
 * @returns 身份
 */
const createPrincipal = (id: string, roles: Role[]): Principal => ({
  id,
  kind: 'user',
  username: id,
  displayName: id,
  tenantId: 'default',
  roles,
  source: 'session',
  provider: 'oidc',
});

/** 普通用户 Alice */
const alice = createPrincipal('user:alice', ['downloader']);

/** 普通用户 Bob */
const bob = createPrincipal('user:bob', ['downloader']);

/** 内置操作员 */
const operator = createPrincipal(OPERATOR_PRINCIPAL_ID, ['operator']);

/** 管理员 */
const admin = createPrincipal('user:admin', ['admin']);

describe('Headless 媒体任务归属隔离', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'yuna-media-owner-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('创建时记录归属并按主体过滤列表', async () => {
    const harness = createMediaHarness(root);
    const aliceTask = await harness.service.create(
      { url: 'https://cdn.example.com/alice.m3u8', dir: root },
      alice,
    );
    const bobTask = await harness.service.create(
      { url: 'https://cdn.example.com/bob.m3u8', dir: root },
      bob,
    );
    expect(aliceTask.ownerId).toBe(alice.id);
    expect(harness.service.list({}, alice).map((task) => task.id)).toEqual([
      aliceTask.id,
    ]);
    expect(harness.service.list({}, bob).map((task) => task.id)).toEqual([
      bobTask.id,
    ]);
    expect(harness.service.list({}, operator)).toHaveLength(2);
    expect(harness.service.list({}, admin)).toHaveLength(2);
    expect(harness.service.get(aliceTask.id, bob)).toBeUndefined();
    expect(harness.service.get(aliceTask.id, operator)?.id).toBe(aliceTask.id);
    await harness.service.waitForCompletion(aliceTask.id);
    await harness.service.waitForCompletion(bobTask.id);
  });

  it('跨用户控制返回不存在且不泄漏任务存在性', async () => {
    const harness = createMediaHarness(root);
    const bobTask = await harness.service.create(
      { url: 'https://cdn.example.com/bob.m3u8', dir: root },
      bob,
    );
    const notFound = { code: 'MEDIA_TASK_NOT_FOUND' };
    await expect(harness.service.pause(bobTask.id, alice)).rejects.toMatchObject(
      notFound,
    );
    await expect(
      harness.service.resume(bobTask.id, alice),
    ).rejects.toMatchObject(notFound);
    await expect(
      harness.service.cancel(bobTask.id, alice),
    ).rejects.toMatchObject(notFound);
    await expect(harness.service.retry(bobTask.id, alice)).rejects.toMatchObject(
      notFound,
    );
    expect(harness.service.get(bobTask.id, bob)?.id).toBe(bobTask.id);
    await harness.service.cancel(bobTask.id, bob);
  });

  it('清理仅移除当前主体可访问的已结束任务', async () => {
    const harness = createMediaHarness(root);
    const aliceTask = await harness.service.create(
      { url: 'https://cdn.example.com/alice.m3u8', dir: root },
      alice,
    );
    const bobTask = await harness.service.create(
      { url: 'https://cdn.example.com/bob.m3u8', dir: root },
      bob,
    );
    await harness.service.cancel(aliceTask.id, alice);
    await harness.service.cancel(bobTask.id, bob);
    expect(harness.service.clearFinished(alice)).toBe(1);
    expect(harness.service.get(bobTask.id, operator)?.id).toBe(bobTask.id);
    expect(harness.service.clearFinished(admin)).toBe(1);
    expect(harness.service.list({}, operator)).toHaveLength(0);
  });

  it('归属随任务持久化并在重启后保持', async () => {
    const file = join(root, 'tasks.json');
    const store = createJsonMediaTaskStore(file);
    const harness = createMediaHarness(root, { store });
    const task = await harness.service.create(
      { url: 'https://cdn.example.com/alice.m3u8', dir: root },
      alice,
    );
    await harness.service.waitForCompletion(task.id);
    await store.flush?.();
    const raw = JSON.parse(readFileSync(file, 'utf8')) as {
      tasks: Array<{ ownerId?: string }>;
    };
    expect(raw.tasks[0]?.ownerId).toBe(alice.id);
    const reloaded = createMediaHarness(root, { store }).service;
    expect(reloaded.get(task.id, bob)).toBeUndefined();
    expect(reloaded.get(task.id, alice)?.id).toBe(task.id);
    expect(reloaded.list({}, operator)).toHaveLength(1);
    await store.flush?.();
  });

  it('旧持久化任务缺少归属时迁移为操作员', async () => {
    const legacy = {
      id: 'legacy-task',
      url: 'https://cdn.example.com/legacy.m3u8',
      kind: 'hls',
      dir: root,
      filename: 'legacy.mp4',
      outputPath: join(root, 'legacy.mp4'),
      status: 'completed',
      progress: 100,
      downloadedBytes: 10,
      totalBytes: 10,
      durationMs: 1000,
      segmentsTotal: 1,
      segmentsCompleted: 1,
      error: '',
      sourcePage: '',
      createdAt: 1,
      updatedAt: 1,
      completedAt: 1,
      input: { url: 'https://cdn.example.com/legacy.m3u8' },
    };
    const parsed = parsePersistedMediaTasks(
      JSON.stringify({ version: 1, tasks: [legacy] }),
    );
    expect(parsed[0]?.ownerId).toBe(OPERATOR_PRINCIPAL_ID);
    const file = join(root, 'legacy.json');
    await writeFile(file, JSON.stringify({ version: 1, tasks: [legacy] }));
    const store = createJsonMediaTaskStore(file);
    const service = createMediaHarness(root, { store }).service;
    expect(service.get('legacy-task', operator)?.id).toBe('legacy-task');
    expect(service.get('legacy-task', alice)).toBeUndefined();
    await store.flush?.();
  });
});
