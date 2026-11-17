/**
 * 会话包存储适配层单测
 * 覆盖真实会话 entries 读取、包文件写入读取与路径边界。
 */
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { writeSessionFile } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import { createFsSessionPackStorage } from '../sessionPackStorage';
import { SessionPackError } from '../sessionPackTypes';

/** 创建临时目录 */
async function createTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'session-pack-storage-'));
}

describe('sessionPackStorage 真实 entries 与包文件', () => {
  it('按工作区键与线程 id 读取真实会话 entries', async () => {
    const root = await createTempDir();
    const sessionRoot = path.join(root, 'yuna-sessions');
    const file = sessionFilePath({ root: sessionRoot, workspaceKey: 'ws-a', threadId: 't1' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeSessionFile(
      file,
      { threadId: 't1', workspaceKey: 'ws-a', title: '会话一', createdAt: 1_700_000_000_000 },
      [
        { id: 'e1', kind: 'message', parentId: null, timestamp: 1_700_000_000_001, role: 'user', content: '你好' },
      ],
    );

    const storage = createFsSessionPackStorage({ sessionRoot });
    const entries = await storage.readEntries({ workspaceKey: 'ws-a', threadId: 't1' });

    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('e1');
    expect(entries[0].kind).toBe('message');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('写入包文件后可读回原文', async () => {
    const root = await createTempDir();
    const storage = createFsSessionPackStorage({ sessionRoot: path.join(root, 'sessions') });
    const file = await storage.writePack({
      directory: path.join(root, 'packs'),
      fileName: 'thread-1.ypack',
      text: 'pack-body',
    });

    expect(path.basename(file)).toBe('thread-1.ypack');
    expect(await storage.readPack(file)).toBe('pack-body');
    await fs.rm(root, { recursive: true, force: true });
  });

  it('拒绝越界包文件名', async () => {
    const root = await createTempDir();
    const storage = createFsSessionPackStorage({ sessionRoot: path.join(root, 'sessions') });
    const error = await storage
      .writePack({
        directory: path.join(root, 'packs'),
        fileName: '../evil.ypack',
        text: 'pack-body',
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SessionPackError);
    expect((error as SessionPackError).code).toBe('UNSAFE_PATH');
    await fs.rm(root, { recursive: true, force: true });
  });
});
