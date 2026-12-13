// info 会话冷存储释放接线测试：GC 驱逐会话后删除 spill 文件、释放常驻句柄，再次外置可重建
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { releaseSessionColdStore, disposeSessionColdStoresForTests } from '../sessionColdStowCore';
import {
  appendCompactionEntry,
  appendMessageEntry,
  readSessionEntries,
  sessionFilePath,
  type SessionStoreMessage,
  type SessionThreadMeta,
} from '../sessionStoreCore';
import { runSessionMaintenance } from '../sessionMaintenanceHost';

// info 生成长文本（超过外置阈值）
function bigText(seed: string, length = 3000): string {
  return `${seed}-${'x'.repeat(length)}`;
}

// info 目录内 spill 文件列表
function findSpillFiles(dir: string): string[] {
  return fs.readdirSync(dir).filter((name) => name.startsWith('.session-cold-'));
}

describe('会话冷存储释放接线', () => {
  let root = '';
  // info 会话线程元数据
  const meta: SessionThreadMeta = { workspaceKey: 'folder:demo', title: '会话', createdAt: 1000 };

  // info 写入若干大消息并压缩，触发上下文外消息外置；返回会话文件路径
  async function seedCompactedSession(threadId: string): Promise<string> {
    const ids: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const message: SessionStoreMessage = {
        id: `${threadId}-m${index}`,
        role: 'user',
        content: bigText(`${threadId}-${index}`),
      };
      const created = await appendMessageEntry({ root, meta, threadId, message });
      ids.push(created.id);
    }
    await appendCompactionEntry({
      root,
      meta,
      threadId,
      summary: '历史摘要',
      firstKeptEntryId: ids[4],
      tokensBefore: 1000,
    });
    return sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId });
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-cold-gc-'));
  });

  afterEach(() => {
    disposeSessionColdStoresForTests();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('GC 驱逐会话后删除 spill 文件并释放句柄，再次外置可重建', async () => {
    const threadId = 'gc-1';
    const file = await seedCompactedSession(threadId);
    const dir = path.dirname(file);
    // info 首次外置已生成 spill（Windows 常驻句柄，文件可见）
    if (process.platform === 'win32') {
      expect(findSpillFiles(dir).length).toBeGreaterThan(0);
    }

    // info 走真实清理主链：体积与年龄双阈值同时超限触发驱逐
    const result = await runSessionMaintenance({ root, maxSizeBytes: 0, maxAgeMs: 0 });
    expect(result.removed).toContain(threadId);
    expect(fs.existsSync(file)).toBe(false);
    // info 驱逐后 spill 文件被删除，句柄已释放（未释放则 Windows 下无法删除）
    expect(findSpillFiles(dir)).toEqual([]);
    // info 已释放的文件再次释放无副作用
    expect(releaseSessionColdStore(file)).toBe(false);

    // info 再次外置可重建：重新落盘并压缩后读取透明回载
    const rebuiltFile = await seedCompactedSession(threadId);
    const entries = await readSessionEntries(rebuiltFile);
    const first = entries.find((entry) => entry.kind === 'message' && entry.id === `${threadId}-m0`);
    expect((first as unknown as { content: string }).content).toBe(bigText(`${threadId}-0`));
    if (process.platform === 'win32') {
      expect(findSpillFiles(dir).length).toBeGreaterThan(0);
    }
  });
});
