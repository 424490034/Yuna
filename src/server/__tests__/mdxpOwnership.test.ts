/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createOwnershipRegistry } from '../auth/ownership';
import type { Principal } from '../auth/principal';
import { MDXP_METHODS } from '../mdxp/constants';
import { createMdxpHandlers } from '../mdxp/handlers';
import { createTempDir } from './helpers/pluginFixtures';
import { startHarness, task } from './helpers/serverHarness';

/**
 * 创建测试身份
 * @param id 身份标识
 * @param tenantId 租户标识
 * @returns 身份
 */
const createPrincipal = (id: string, tenantId: string): Principal => ({
  id,
  kind: 'user',
  username: id,
  displayName: id,
  tenantId,
  roles: ['downloader'],
  source: 'session',
  provider: 'oidc',
});

describe('MDXP 任务归属', () => {
  let root = '';

  beforeEach(async () => {
    root = await createTempDir('mdxp-ownership');
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('下载任务按身份认领并隔离读取与控制', async () => {
    const harness = await startHarness();
    const ownership = createOwnershipRegistry({
      filePath: path.join(root, 'ownership.json'),
    });
    ownership.load();
    const handlers = createMdxpHandlers({
      core: harness.core,
      config: harness.config,
      ownership,
    });
    const alice = createPrincipal('user:alice', 'tenant-a');
    const bob = createPrincipal('user:bob', 'tenant-b');
    const add = handlers[MDXP_METHODS.downloadAdd];
    const get = handlers[MDXP_METHODS.taskGet];
    const list = handlers[MDXP_METHODS.taskList];
    const pause = handlers[MDXP_METHODS.taskPause];
    if (!add || !get || !list || !pause) {
      throw new Error('MDXP 处理器缺失');
    }

    try {
      await add(
        { kind: 'url', uri: 'https://example.com/file.zip' },
        { principal: alice },
      );
      expect(ownership.get(task.gid)?.ownerId).toBe(alice.id);

      const aliceTask = (await get(
        { taskId: task.gid },
        { principal: alice },
      )) as { task: { id: string } | null };
      expect(aliceTask.task?.id).toBe(task.gid);

      const bobTask = (await get(
        { taskId: task.gid },
        { principal: bob },
      )) as { task: unknown };
      expect(bobTask.task).toBeNull();

      const bobList = (await list({}, { principal: bob })) as {
        tasks: unknown[];
        total: number;
      };
      expect(bobList.tasks).toEqual([]);
      expect(bobList.total).toBe(0);

      await expect(
        pause({ taskId: task.gid }, { principal: bob }),
      ).rejects.toMatchObject({
        code: -32002,
        httpStatus: 404,
      });
    } finally {
      await new Promise<void>((resolve) =>
        harness.server.close(() => resolve()),
      );
    }
  });
});
