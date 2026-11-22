/**
 * OVNFS 任务工作区清理接入任务记录桥测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInProcessOvnfsClient } from '../checkouts';
import { OVNFS_CHECKOUT_FILE } from '../taskRecord';
import { cleanupOvnfsTaskWorkspace } from '../ovnfsTaskWorkspaceCleanup';
import { mountWorkspace } from './helpers/ovnfsServiceTestHelper';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('cleanupOvnfsTaskWorkspace 任务记录桥', () => {
  it('卸载挂载后释放记录的检出', async () => {
    const dir = await tempDir('ovnfs-bridge-');
    const checkoutBase = await tempDir('ovnfs-bridge-checkouts-');
    const client = createInProcessOvnfsClient({ baseDir: checkoutBase });
    try {
      await fs.writeFile(path.join(dir, 'a.txt'), 'a', 'utf8');
      const checkout = await client.newCheckout({ dir, name: 'wt-task' });
      await fs.writeFile(
        path.join(dir, OVNFS_CHECKOUT_FILE),
        JSON.stringify({ command: 'in-process', checkout: 'wt-task', base: checkoutBase }),
        'utf8',
      );
      const mounted = mountWorkspace(dir);
      const result = await cleanupOvnfsTaskWorkspace({
        handle: {
          taskId: 'task',
          backend: 'ovnfs',
          workspaceRoot: dir,
          mountId: 'test-mount',
          service: mounted.service,
        },
        success: true,
      });
      expect(result.mountCleared).toBe(true);
      expect(result.reason).toContain('已释放记录的检出');
      await expect(fs.access(checkout.checkout.path)).rejects.toBeDefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
      await fs.rm(checkoutBase, { recursive: true, force: true });
    }
  });

  it('无记录时只卸载挂载', async () => {
    const dir = await tempDir('ovnfs-bridge-none-');
    try {
      const mounted = mountWorkspace(dir);
      const result = await cleanupOvnfsTaskWorkspace({
        handle: {
          taskId: 'task',
          backend: 'ovnfs',
          workspaceRoot: dir,
          mountId: 'test-mount',
          service: mounted.service,
        },
        success: true,
      });
      expect(result.ok).toBe(true);
      expect(result.mountCleared).toBe(true);
      expect(result.reason).not.toContain('已释放记录的检出');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
