/**
 * @jest-environment node
 */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { loadServerConfig } from '../config';
import {
  createHeadlessAuthRuntime,
  type HeadlessAuthRuntime,
  type IssuedSession,
} from '../auth/runtime';
import type { StorageService } from '../core/btStorage/types';
import type { BtStorageOperationSnapshot } from '../core/btStorage/types';
import { HttpError } from '../core/errors';
import { request, startHarness } from './helpers/serverHarness';

/** 任务 GID */
const GID = '0123456789abcdef';

/** 操作快照 */
const snapshot: BtStorageOperationSnapshot = {
  id: 'op-1',
  taskId: GID,
  mode: 'move',
  phase: 'prepared',
  state: 'running',
  checkedPieces: 0,
  totalPieces: 0,
  validPieces: 0,
  movedFiles: 0,
  totalFiles: 1,
  path: '/downloads/source',
  createdAt: 1,
  updatedAt: 2,
};

/** 存储服务假实现 */
interface FakeStorage extends StorageService {
  /** 开始调用 */
  start: jest.Mock;
  /** 查询调用 */
  get: jest.Mock;
  /** 取消调用 */
  cancel: jest.Mock;
  /** 校验结果查询 */
  getVerification: jest.Mock;
}

/**
 * 创建存储服务假实现
 * @returns 假服务
 */
const createFakeStorage = (): FakeStorage =>
  ({
    start: jest.fn(async () => ({ operationId: 'op-1', operation: snapshot })),
    get: jest.fn((_gid: string, operationId: string) =>
      operationId === 'op-1' ? snapshot : undefined,
    ),
    cancel: jest.fn(() => true),
    getVerification: jest.fn(() => undefined),
    recoverInterrupted: jest.fn(async () => undefined),
    dispose: jest.fn(),
  }) as unknown as FakeStorage;

describe('任务存储路由', () => {
  let directory = '';
  let runtime: HeadlessAuthRuntime;
  let downloader: IssuedSession;
  let outsider: IssuedSession;
  let viewer: IssuedSession;
  let server: http.Server | null = null;
  let port = 0;
  let storage: FakeStorage;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'yuna-storage-routes-'));
    const config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: directory,
        YUNA_AUTH_TOKEN: 'secret-token',
        YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
      },
      cwd: directory,
    });
    runtime = createHeadlessAuthRuntime(config.auth);
    downloader = runtime.issueSession({
      provider: 'ldap',
      subject: 'dev',
      username: 'dev',
      displayName: 'dev',
      email: '',
      groups: ['developers'],
    });
    outsider = runtime.issueSession({
      provider: 'ldap',
      subject: 'other',
      username: 'other',
      displayName: 'other',
      email: '',
      groups: ['developers'],
    });
    viewer = runtime.issueSession({
      provider: 'ldap',
      subject: 'viewer',
      username: 'viewer',
      displayName: 'viewer',
      email: '',
      groups: [],
    });
    runtime.ownership.claim(GID, downloader.principal);
    storage = createFakeStorage();
    const harness = await startHarness(
      {},
      undefined,
      undefined,
      runtime,
      storage,
    );
    server = harness.server;
    port = harness.port;
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
    await rm(directory, { recursive: true, force: true });
  });

  /**
   * 生成会话 Cookie 头
   * @param session 会话
   * @returns 请求头
   */
  const headersFor = (session: IssuedSession): Record<string, string> => ({
    cookie: `${runtime.config.cookie.name}=${session.token}`,
  });

  it('创建、查询与取消存储操作', async () => {
    const created = await request(port, `/api/tasks/${GID}/storage`, {
      method: 'POST',
      body: { mode: 'move', directory: '/downloads/target', resume: false },
      headers: headersFor(downloader),
    });
    expect(created.status).toBe(202);
    expect(created.body?.operationId).toBe('op-1');
    expect((created.body?.operation as { phase?: string }).phase).toBe(
      'prepared',
    );
    expect(storage.start).toHaveBeenCalledWith({
      gid: GID,
      mode: 'move',
      directory: '/downloads/target',
      resume: false,
    });

    const status = await request(
      port,
      `/api/tasks/${GID}/storage/op-1`,
      { headers: headersFor(downloader) },
    );
    expect(status.status).toBe(200);
    expect((status.body?.operation as { state?: string }).state).toBe(
      'running',
    );

    const cancelled = await request(
      port,
      `/api/tasks/${GID}/storage/op-1/cancel`,
      { method: 'POST', headers: headersFor(downloader) },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({
      operationId: 'op-1',
      cancelled: true,
    });
  });

  it('拒绝非法模式与缺失目标目录', async () => {
    const invalidMode = await request(port, `/api/tasks/${GID}/storage`, {
      method: 'POST',
      body: { mode: 'copy', directory: '/downloads/target' },
      headers: headersFor(downloader),
    });
    expect(invalidMode.status).toBe(400);
    expect(
      (invalidMode.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_STORAGE_MODE');

    const missingDir = await request(port, `/api/tasks/${GID}/storage`, {
      method: 'POST',
      body: { mode: 'move' },
      headers: headersFor(downloader),
    });
    expect(missingDir.status).toBe(400);
    expect(
      (missingDir.body?.error as { code?: string } | undefined)?.code,
    ).toBe('STORAGE_TARGET_REQUIRED');
  });

  it('校验角色与任务归属', async () => {
    const viewerResponse = await request(port, `/api/tasks/${GID}/storage`, {
      method: 'POST',
      body: { mode: 'recheck' },
      headers: headersFor(viewer),
    });
    expect(viewerResponse.status).toBe(403);

    const outsiderResponse = await request(port, `/api/tasks/${GID}/storage`, {
      method: 'POST',
      body: { mode: 'recheck' },
      headers: headersFor(outsider),
    });
    expect(outsiderResponse.status).toBe(403);
  });

  it('创建重新校验并读取持久化结果', async () => {
    storage.getVerification.mockReturnValue({
      gid: GID,
      state: 'success',
      complete: true,
      checkedPieces: 4,
      totalPieces: 4,
      validPieces: 4,
      missingFiles: [],
      invalidFiles: [],
      error: '',
      verifiedAt: 10,
    });

    const created = await request(port, `/api/tasks/${GID}/verification`, {
      method: 'POST',
      body: { resume: false },
      headers: headersFor(downloader),
    });
    expect(created.status).toBe(202);
    expect(storage.start).toHaveBeenCalledWith({
      gid: GID,
      mode: 'recheck',
      resume: false,
    });

    const result = await request(port, `/api/tasks/${GID}/verification`, {
      headers: headersFor(downloader),
    });
    expect(result.status).toBe(200);
    expect(result.body?.verification).toMatchObject({
      gid: GID,
      state: 'success',
      complete: true,
      validPieces: 4,
    });
    expect(
      (result.body?.capabilities as { priority?: boolean } | undefined)
        ?.priority,
    ).toBe(false);
  });

  it('校验结果查询遵循角色与归属并返回 404', async () => {
    const viewerWrite = await request(
      port,
      `/api/tasks/${GID}/verification`,
      { method: 'POST', body: {}, headers: headersFor(viewer) },
    );
    expect(viewerWrite.status).toBe(403);

    const viewerResponse = await request(
      port,
      `/api/tasks/${GID}/verification`,
      { headers: headersFor(viewer) },
    );
    expect(viewerResponse.status).toBe(403);

    const outsiderResponse = await request(
      port,
      `/api/tasks/${GID}/verification`,
      { headers: headersFor(outsider) },
    );
    expect(outsiderResponse.status).toBe(403);

    const missing = await request(port, `/api/tasks/${GID}/verification`, {
      headers: headersFor(downloader),
    });
    expect(missing.status).toBe(404);
    expect(
      (missing.body?.error as { code?: string } | undefined)?.code,
    ).toBe('TASK_VERIFICATION_NOT_FOUND');
  });

  it('返回 409 冲突与 404 未知操作', async () => {
    storage.start.mockRejectedValueOnce(
      new HttpError(409, 'STORAGE_OPERATION_CONFLICT', '任务已有存储操作进行中'),
    );
    const conflict = await request(port, `/api/tasks/${GID}/storage`, {
      method: 'POST',
      body: { mode: 'recheck' },
      headers: headersFor(downloader),
    });
    expect(conflict.status).toBe(409);
    expect(
      (conflict.body?.error as { code?: string } | undefined)?.code,
    ).toBe('STORAGE_OPERATION_CONFLICT');

    const missing = await request(
      port,
      `/api/tasks/${GID}/storage/missing`,
      { headers: headersFor(downloader) },
    );
    expect(missing.status).toBe(404);
    expect(
      (missing.body?.error as { code?: string } | undefined)?.code,
    ).toBe('STORAGE_OPERATION_NOT_FOUND');
  });
});
