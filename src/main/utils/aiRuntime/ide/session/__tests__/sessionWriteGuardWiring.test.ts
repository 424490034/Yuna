/**
 * 会话追加并发守卫单测（体积基准冲突与重读重试）
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { appendEntries, encodeHeaderLine, readEntries, writeSessionFile } from '../sessionJsonlCore';
import { appendMessageEntry, readSessionEntries, sessionFilePath } from '../sessionStoreCore';

/** 创建空会话文件并返回路径 */
async function createFile(root: string): Promise<string> {
  const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 't1' });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId: 't1', workspaceKey: 'ws', title: 't1', createdAt: 1000 },
    [],
  );
  return file;
}

describe('追加并发守卫', () => {
  let root = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuan-write-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('体积与基准不一致时拒绝写入', async () => {
    const file = await createFile(root);
    const before = (await fs.stat(file)).size;
    const result = await appendEntries(file, [{ id: 'a' }], before - 1);
    expect(result.conflict).toBe(true);
    const read = await readEntries(file);
    expect(read.entries).toEqual([]);
  });

  it('体积一致时正常追加', async () => {
    const file = await createFile(root);
    const size = (await fs.stat(file)).size;
    const result = await appendEntries(file, [{ id: 'a' }], size);
    expect(result.conflict).toBeUndefined();
    expect(result.ok).toBe(true);
    expect((await readEntries(file)).entries).toHaveLength(1);
  });

  it('并发追加两条消息均成功且父链正确', async () => {
    const file = await createFile(root);
    const [first, second] = await Promise.all([
      appendMessageEntry({
        root,
        meta: { workspaceKey: 'ws', title: 't1', createdAt: 1000 },
        threadId: 't1',
        message: { id: 'm1', role: 'user', content: '一' },
      }),
      appendMessageEntry({
        root,
        meta: { workspaceKey: 'ws', title: 't1', createdAt: 1000 },
        threadId: 't1',
        message: { id: 'm2', role: 'assistant', content: '二' },
      }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const entries = await readSessionEntries(file);
    expect(entries).toHaveLength(2);
    const ids = entries.map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining(['m1', 'm2']));
    const [head, tail] = ids;
    expect(entries.find((entry) => entry.id === tail)?.parentId).toBe(head);
  });

  it('外部追加后重试仍能落盘且父节点指向最新末条', async () => {
    const file = await createFile(root);
    const current = await readSessionEntries(file);
    // 模拟另一个写方在读取后追加
    await appendEntries(file, [
      { id: 'other', parentId: current.length > 0 ? current[current.length - 1].id : null, timestamp: 1, kind: 'message', role: 'user', content: '外部' },
    ]);
    const result = await appendMessageEntry({
      root,
      meta: { workspaceKey: 'ws', title: 't1', createdAt: 1000 },
      threadId: 't1',
      message: { id: 'mine', role: 'user', content: '本次' },
    });
    expect(result.ok).toBe(true);
    expect(result.parentId).toBe('other');
    expect((await readSessionEntries(file)).map((entry) => entry.id)).toEqual(['other', 'mine']);
  });

  it('头部行可被解析', async () => {
    const header = encodeHeaderLine({ threadId: 't9', workspaceKey: 'ws', title: '标题', createdAt: 1 });
    expect(header).toContain('t9');
  });
});
