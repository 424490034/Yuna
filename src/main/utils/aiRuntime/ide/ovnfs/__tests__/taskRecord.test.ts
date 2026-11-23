/**
 * 任务隔离检出记录释放测试
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInProcessOvnfsClient } from '../checkouts';
import { OVNFS_CHECKOUT_FILE, releaseOvnfsCheckout } from '../taskRecord';

/** 创建真实临时目录 */
async function tempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** 写入文件并创建父目录 */
async function writeFile(root: string, relative: string, content: string): Promise<void> {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

/** 写入隔离记录 */
async function writeRecord(dir: string, record: Record<string, string>): Promise<void> {
  await fs.writeFile(path.join(dir, OVNFS_CHECKOUT_FILE), JSON.stringify(record), 'utf8');
}

describe('releaseOvnfsCheckout', () => {
  it('无记录时返回 false', async () => {
    const dir = await tempDir('ovnfs-task-none-');
    try {
      await expect(releaseOvnfsCheckout(dir)).resolves.toBe(false);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('释放记录的主检出与起始检出', async () => {
    const dir = await tempDir('ovnfs-task-release-');
    const source = path.join(dir, 'source');
    const checkoutBase = path.join(dir, 'checkouts');
    const client = createInProcessOvnfsClient({ baseDir: checkoutBase });
    try {
      await writeFile(source, 'a.txt', 'a');
      const main = await client.newCheckout({ dir: source, name: 'wt-main' });
      const start = await client.newCheckout({ dir: source, name: 'wt-start' });
      await writeRecord(dir, {
        command: 'in-process',
        checkout: 'wt-main',
        start: 'wt-start',
        base: checkoutBase,
      });
      await expect(releaseOvnfsCheckout(dir)).resolves.toBe(true);
      await expect(fs.access(main.checkout.path)).rejects.toBeDefined();
      await expect(fs.access(start.checkout.path)).rejects.toBeDefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('非法记录抛出而不是假成功', async () => {
    const dir = await tempDir('ovnfs-task-invalid-');
    try {
      await fs.writeFile(path.join(dir, OVNFS_CHECKOUT_FILE), '{bad', 'utf8');
      await expect(releaseOvnfsCheckout(dir)).rejects.toThrow('JSON');
      await writeRecord(dir, { command: 'in-process' });
      await expect(releaseOvnfsCheckout(dir)).rejects.toThrow('非法');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('可注入客户端释放外部检出', async () => {
    const dir = await tempDir('ovnfs-task-injected-');
    const source = path.join(dir, 'source');
    const checkoutBase = path.join(dir, 'checkouts');
    const client = createInProcessOvnfsClient({ baseDir: checkoutBase });
    try {
      await writeFile(source, 'a.txt', 'a');
      const main = await client.newCheckout({ dir: source, name: 'wt-external' });
      await writeRecord(dir, { command: 'daemon', checkout: 'wt-external' });
      await expect(releaseOvnfsCheckout(dir, { client })).resolves.toBe(true);
      await expect(fs.access(main.checkout.path)).rejects.toBeDefined();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
