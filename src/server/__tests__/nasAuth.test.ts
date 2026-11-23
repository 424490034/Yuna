/**
 * @jest-environment node
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StorageService } from '../core/btStorage/types';
import type { BtStorageOperationSnapshot } from '../../main/utils/aria2/types/btStorage';
import { request, task } from './helpers/serverHarness';
import { startNasHarness, type NasHarness } from './helpers/nasHarness';

/**
 * 构造 NAS 请求头
 * @param user 测试用户
 * @returns 请求头
 */
const nasHeaders = (user: string): Record<string, string> => ({
  'x-test-nas-user': user,
});

describe('NAS 身份认证与受信监听', () => {
  let harness: NasHarness;

  beforeAll(async () => {
    harness = await startNasHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('缺少平台身份时拒绝访问', async () => {
    const response = await request(harness.port, '/api/tasks');
    expect(response.status).toBe(401);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('NAS_IDENTITY_REJECTED');
  });

  it('未知平台身份时拒绝访问', async () => {
    const response = await request(harness.port, '/api/tasks', {
      headers: nasHeaders('intruder'),
    });
    expect(response.status).toBe(401);
  });

  it('非受信监听直接拒绝', async () => {
    const untrusted = await startNasHarness({ trusted: false });
    try {
      const response = await request(untrusted.port, '/api/tasks', {
        headers: nasHeaders('alice'),
      });
      expect(response.status).toBe(403);
      expect(
        (response.body?.error as { code?: string } | undefined)?.code,
      ).toBe('UNTRUSTED_NAS_LISTENER');
    } finally {
      await untrusted.close();
    }
  });

  it('平台管理员映射为 admin，普通账号映射为 downloader', async () => {
    const alice = await request(harness.port, '/api/nas/status', {
      headers: nasHeaders('alice'),
    });
    expect(alice.status).toBe(200);
    expect((alice.body?.user as { roles: string[] }).roles).toEqual([
      'downloader',
    ]);
    expect(alice.body?.canManageAll).toBe(false);

    const admin = await request(harness.port, '/api/nas/status', {
      headers: nasHeaders('admin'),
    });
    expect(admin.status).toBe(200);
    expect((admin.body?.user as { roles: string[] }).roles).toEqual(['admin']);
    expect(admin.body?.canManageAll).toBe(true);
  });

  it('目录浏览与删除接口仅作用于授权根目录', async () => {
    const file = path.join(harness.root, 'sample.bin');
    await writeFile(file, 'sample');
    const browse = await request(
      harness.port,
      `/api/nas/browse?path=${encodeURIComponent(harness.root)}`,
      { headers: nasHeaders('alice') },
    );
    expect(browse.status).toBe(200);
    expect(
      (browse.body?.entries as Array<{ name: string }>).map(
        (entry) => entry.name,
      ),
    ).toContain('sample.bin');

    const removed = await request(harness.port, '/api/nas/files/remove', {
      method: 'POST',
      headers: nasHeaders('alice'),
      body: { path: file },
    });
    expect(removed.status).toBe(200);

    const outside = await request(harness.port, '/api/nas/files/remove', {
      method: 'POST',
      headers: nasHeaders('alice'),
      body: { path: path.join(harness.root, '..', 'outside.bin') },
    });
    expect(outside.status).toBe(403);
  });

  it('跨站写请求因来源不匹配被拒绝', async () => {
    const response = await request(harness.port, '/api/tasks', {
      method: 'POST',
      headers: {
        ...nasHeaders('alice'),
        origin: 'https://evil.example',
      },
      body: { uris: ['https://example.com/file.zip'] },
    });
    expect(response.status).toBe(403);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('NAS_ORIGIN_REJECTED');
  });
});

describe('NAS 任务归属隔离', () => {
  let harness: NasHarness;

  beforeAll(async () => {
    harness = await startNasHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('普通账号只能看到并操作自己的任务', async () => {
    const created = await request(harness.port, '/api/tasks', {
      method: 'POST',
      headers: nasHeaders('alice'),
      body: {
        uris: ['https://example.com/file.zip'],
        dir: harness.root,
      },
    });
    expect(created.status).toBe(201);
    const gid = String((created.body as { gids: string[] }).gids[0]);

    const aliceList = await request(harness.port, '/api/tasks', {
      headers: nasHeaders('alice'),
    });
    expect((aliceList.body?.tasks as unknown[]).length).toBe(1);

    const bobList = await request(harness.port, '/api/tasks', {
      headers: nasHeaders('bob'),
    });
    expect((bobList.body?.tasks as unknown[]).length).toBe(0);

    const bobDetail = await request(harness.port, `/api/tasks/${gid}`, {
      headers: nasHeaders('bob'),
    });
    expect(bobDetail.status).toBe(403);

    const bobDelete = await request(harness.port, `/api/tasks/${gid}`, {
      method: 'DELETE',
      headers: nasHeaders('bob'),
    });
    expect(bobDelete.status).toBe(403);

    const adminList = await request(harness.port, '/api/tasks', {
      headers: nasHeaders('admin'),
    });
    expect((adminList.body?.tasks as unknown[]).length).toBe(1);

    const aliceDelete = await request(harness.port, `/api/tasks/${gid}`, {
      method: 'DELETE',
      headers: nasHeaders('alice'),
    });
    expect(aliceDelete.status).toBe(200);
  });

  it('目录写权限不足时拒绝创建任务', async () => {
    const denied = await startNasHarness({ denyWrites: ['bob'] });
    try {
      for (const route of ['/api/tasks', '/api/TASKS', '/api/tasks/']) {
        const response = await request(denied.port, route, {
          method: 'POST',
          headers: nasHeaders('bob'),
          body: {
            uris: ['https://example.com/file.zip'],
            dir: denied.root,
          },
        });
        expect(response.status).toBe(403);
        expect(
          (response.body?.error as { code?: string } | undefined)?.code,
        ).toBe('NAS_PERMISSION_DENIED');
      }
      expect(denied.core.addTasks).not.toHaveBeenCalled();
    } finally {
      await denied.close();
    }
  });
});

describe('NAS 任务文件删除权限', () => {
  let harness: NasHarness;

  beforeAll(async () => {
    harness = await startNasHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  afterEach(() => {
    harness.core.deleteFiles.mockClear();
    harness.core.getTask.mockResolvedValue(task);
  });

  /**
   * 创建并归属一个任务
   * @param gid 指定任务 GID
   * @returns 任务 GID
   */
  const createTask = async (gid?: string): Promise<string> => {
    if (gid) {
      harness.core.addTasks.mockResolvedValueOnce([gid]);
    }
    const created = await request(harness.port, '/api/tasks', {
      method: 'POST',
      headers: nasHeaders('alice'),
      body: {
        uris: ['https://example.com/file.zip'],
        dir: harness.root,
      },
    });
    expect(created.status).toBe(201);
    return String((created.body as { gids: string[] }).gids[0]);
  };

  it('删除文件前以 deletable 权限校验任务输出', async () => {
    const gid = await createTask();
    const file = path.join(harness.root, 'done.bin');
    await writeFile(file, 'data');
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir: harness.root,
      files: [
        {
          index: 0,
          path: file,
          length: 4,
          completedLength: 4,
          selected: true,
          uris: [],
        },
      ],
    });
    const spy = jest.spyOn(harness.files, 'authorizeTaskOutputs');
    try {
      const response = await request(
        harness.port,
        '/api/tasks/batch/delete-files',
        {
          method: 'POST',
          headers: nasHeaders('alice'),
          body: { gids: [gid] },
        },
      );
      expect(response.status).toBe(200);
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'alice' }),
        { gid, dir: harness.root, files: [file] },
        'deletable',
      );
      expect(harness.core.deleteFiles).toHaveBeenCalledWith({
        gids: [gid],
        deleteFiles: true,
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('非归属账号批量删除文件时拒绝', async () => {
    const gid = await createTask();
    const response = await request(
      harness.port,
      '/api/tasks/batch/delete-files',
      {
        method: 'POST',
        headers: nasHeaders('bob'),
        body: { gids: [gid] },
      },
    );
    expect(response.status).toBe(403);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('PERMISSION_DENIED');
    expect(harness.core.deleteFiles).not.toHaveBeenCalled();
  });

  it('输出路径越界时拒绝删除且不执行删除', async () => {
    const gid = await createTask();
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir: path.join(harness.root, '..', 'outside'),
      files: [],
    });
    const response = await request(
      harness.port,
      '/api/tasks/batch/delete-files',
      {
        method: 'POST',
        headers: nasHeaders('alice'),
        body: { gids: [gid] },
      },
    );
    expect(response.status).toBe(403);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('NAS_PATH_OUTSIDE_ROOTS');
    expect(harness.core.deleteFiles).not.toHaveBeenCalled();
  });

  it('批量删除任一任务无权限时整体拒绝', async () => {
    const allowed = await createTask('1111111111111111');
    const denied = await createTask('2222222222222222');
    harness.core.getTask.mockImplementation(async (gid: string) => ({
      ...task,
      gid,
      dir:
        gid === allowed
          ? harness.root
          : path.join(harness.root, '..', 'outside'),
      files: [],
    }));
    const response = await request(
      harness.port,
      '/api/tasks/batch/delete-files',
      {
        method: 'POST',
        headers: nasHeaders('alice'),
        body: { gids: [allowed, denied] },
      },
    );
    expect(response.status).toBe(403);
    expect(harness.core.deleteFiles).not.toHaveBeenCalled();
  });

  it('仅移除任务记录时不触发文件权限校验', async () => {
    const gid = await createTask();
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir: path.join(harness.root, '..', 'outside'),
      files: [],
    });
    const response = await request(
      harness.port,
      '/api/tasks/batch/delete-files',
      {
        method: 'POST',
        headers: nasHeaders('alice'),
        body: { gids: [gid], deleteFiles: false },
      },
    );
    expect(response.status).toBe(200);
    expect(harness.core.deleteFiles).toHaveBeenCalledWith({
      gids: [gid],
      deleteFiles: false,
    });
  });
});

describe('NAS 目录视图与存储目标校验', () => {
  let harness: NasHarness;
  const start = jest.fn(async () => ({
    operationId: 'op-1',
    operation: {
      id: 'op-1',
      taskId: task.gid,
      mode: 'move' as const,
      phase: 'prepared' as const,
      state: 'running' as const,
      checkedPieces: 0,
      totalPieces: 0,
      validPieces: 0,
      movedFiles: 0,
      totalFiles: 0,
      path: '',
      createdAt: 0,
      updatedAt: 0,
    } satisfies BtStorageOperationSnapshot,
  }));
  const storage: StorageService = {
    start,
    get: jest.fn(() => undefined),
    cancel: jest.fn(() => false),
    getVerification: jest.fn(() => undefined),
    recoverInterrupted: jest.fn(async () => undefined),
    dispose: jest.fn(),
  };

  beforeAll(async () => {
    harness = await startNasHarness({ storage });
  });

  afterAll(async () => {
    await harness.close();
  });

  afterEach(() => {
    jest.clearAllMocks();
    harness.core.getTask.mockResolvedValue(task);
  });

  /**
   * 创建测试任务
   * @returns 任务 GID
   */
  const createTask = async (): Promise<string> => {
    const created = await request(harness.port, '/api/tasks', {
      method: 'POST',
      headers: nasHeaders('alice'),
      body: {
        uris: ['https://example.com/file.zip'],
        dir: harness.root,
      },
    });
    expect(created.status).toBe(201);
    return String((created.body as { gids: string[] }).gids[0]);
  };

  it('浏览接口返回与目录选择器一致的视图', async () => {
    const roots = await request(harness.port, '/api/nas/browse', {
      headers: nasHeaders('alice'),
    });
    expect(roots.status).toBe(200);
    const rootListing = roots.body?.listing as {
      path: string;
      parentPath: string | null;
      entries: Array<{ kind: string; path: string }>;
    };
    expect(rootListing.path).toBe('');
    expect(rootListing.parentPath).toBeNull();
    expect(rootListing.entries[0]).toMatchObject({ kind: 'directory' });
    expect(rootListing.entries[0].path).toBe(harness.root);

    const detail = await request(
      harness.port,
      `/api/nas/browse?path=${encodeURIComponent(harness.root)}`,
      { headers: nasHeaders('alice') },
    );
    expect(detail.status).toBe(200);
    const detailListing = detail.body?.listing as {
      path: string;
      parentPath: string | null;
      breadcrumbs: Array<{ path: string }>;
      entries: Array<{ kind: string }>;
    };
    expect(detailListing.path).toBe(harness.root);
    expect(detailListing.parentPath).toBeNull();
    expect(detailListing.breadcrumbs[0]?.path).toBe(harness.root);
  });

  it('BT 文件选择前校验写入路径', async () => {
    const gid = await createTask();
    const file = path.join(harness.root, 'selected.bin');
    await writeFile(file, 'data');
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir: harness.root,
      files: [
        {
          index: 1,
          path: file,
          length: 4,
          completedLength: 0,
          selected: false,
          uris: [],
        },
      ],
    });
    const spy = jest.spyOn(harness.files, 'authorizeTaskOutputs');
    try {
      const response = await request(
        harness.port,
        `/api/tasks/${gid}/select-files`,
        {
          method: 'POST',
          headers: nasHeaders('alice'),
          body: { indexes: [1] },
        },
      );
      expect(response.status).toBe(200);
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'alice' }),
        { gid, dir: harness.root, files: [file] },
        'writable',
      );
      expect(harness.core.setTaskFiles).toHaveBeenCalledWith(gid, [1]);
    } finally {
      spy.mockRestore();
    }
  });

  it('BT 文件选择越界时拒绝且不执行选择', async () => {
    const gid = await createTask();
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir: harness.root,
      files: [
        {
          index: 1,
          path: path.join(harness.root, '..', 'outside.bin'),
          length: 4,
          completedLength: 0,
          selected: false,
          uris: [],
        },
      ],
    });
    const response = await request(
      harness.port,
      `/api/tasks/${gid}/select-files`,
      {
        method: 'POST',
        headers: nasHeaders('alice'),
        body: { indexes: [1] },
      },
    );
    expect(response.status).toBe(403);
    expect(harness.core.setTaskFiles).not.toHaveBeenCalled();
  });

  it('存储搬移目标目录必须在授权范围内', async () => {
    const gid = await createTask();
    harness.core.getTask.mockResolvedValue({
      ...task,
      gid,
      dir: harness.root,
      files: [],
    });
    const response = await request(
      harness.port,
      `/api/tasks/${gid}/storage`,
      {
        method: 'POST',
        headers: nasHeaders('alice'),
        body: {
          mode: 'move',
          directory: path.join(harness.root, '..', 'outside'),
        },
      },
    );
    expect(response.status).toBe(403);
    expect(
      (response.body?.error as { code?: string } | undefined)?.code,
    ).toBe('NAS_PATH_OUTSIDE_ROOTS');
    expect(start).not.toHaveBeenCalled();
  });
});