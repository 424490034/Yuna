// info 会话持久化增量测试：1k/10k 追加、去重、半写修复、缓存失效与旧路径回退
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  appendMessageEntry,
  getCachedSessionEntries,
  loadSession,
  migrateSnapshotToJsonl,
  readSessionEntries,
  sessionFilePath,
  syncSnapshotToJsonl,
  type SessionStoreMessage,
  type SessionThreadMeta,
} from '../sessionStoreCore';
import {
  appendEntries,
  readEntries,
  readSessionFullReadCount,
  resetSessionFullReadCount,
} from '../sessionJsonlCore';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 构造测试消息（小载荷，避免落库前置裁剪干扰）
function makeMessage(id: string): SessionStoreMessage {
  return { id, role: 'user', content: `内容-${id}` };
}

describe('会话持久化增量路径', () => {
  let root = '';
  const meta: SessionThreadMeta = { workspaceKey: 'folder:demo', title: '会话', createdAt: 1000 };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-session-incremental-'));
  });

  afterEach(() => {
    delete process.env.YUNA_SESSION_PERSIST_LEGACY;
    fs.rmSync(root, { recursive: true, force: true });
  });

  // info 线程会话文件路径
  function threadFile(threadId: string): string {
    return sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId });
  }

  it(
    '1k 次逐条追加不触发全量读盘，条目与父链完整',
    async () => {
      const threadId = 't-1k';
      await migrateSnapshotToJsonl({ root, meta, threadId, messages: [] });
      resetSessionFullReadCount();
      for (let index = 0; index < 1000; index += 1) {
        const result = await appendMessageEntry({
          root,
          meta,
          threadId,
          message: makeMessage(`m-${index}`),
        });
        expect(result.ok).toBe(true);
      }
      // info 热写路径只走缓存：不应发生全量读盘
      expect(readSessionFullReadCount()).toBe(0);
      const loaded = await loadSession({ root, meta, threadId });
      expect(loaded.source).toBe('jsonl');
      expect(loaded.messages).toHaveLength(1000);
      expect(loaded.messages[0].id).toBe('m-0');
      expect(loaded.messages[999].id).toBe('m-999');
      expect(readSessionFullReadCount()).toBe(0);
    },
    60000,
  );

  it('10k 批量追加后条目完整且父链逐条相连', async () => {
    const threadId = 't-10k';
    await migrateSnapshotToJsonl({ root, meta, threadId, messages: [] });
    const batch = Array.from({ length: 10000 }, (_, index) => ({
      id: `b-${index}`,
      parentId: index === 0 ? null : `b-${index - 1}`,
      timestamp: 1000 + index,
      kind: 'message',
      role: 'user',
      content: `批量-${index}`,
    }));
    const result = await appendEntries(threadFile(threadId), batch);
    expect(result.ok).toBe(true);
    const read = await readEntries(threadFile(threadId));
    expect(read.tornTail).toBe(false);
    expect(read.entries).toHaveLength(10000);
    expect(read.entries[0].id).toBe('b-0');
    expect(read.entries[0].parentId).toBeNull();
    for (let index = 1; index < read.entries.length; index += 1) {
      expect(read.entries[index].id).toBe(`b-${index}`);
      expect(read.entries[index].parentId).toBe(`b-${index - 1}`);
    }
  });

  it('半写尾行在下次追加前被截断修复，不产生粘连记录', async () => {
    const threadId = 't-torn';
    await migrateSnapshotToJsonl({ root, meta, threadId, messages: [makeMessage('m-0')] });
    const file = threadFile(threadId);
    // info 模拟进程崩溃：半写 entry 缺少换行与收尾
    fs.appendFileSync(file, '{"id":"torn","parentId":"m-0","timestamp":2,"kind":"mess', 'utf8');
    const appended = await appendMessageEntry({
      root,
      meta,
      threadId,
      message: makeMessage('m-1'),
    });
    expect(appended.ok).toBe(true);
    const read = await readEntries(file);
    expect(read.entries.map((entry) => entry.id)).toEqual(['m-0', 'm-1']);
    // info 文件末行必须完整以换行收尾
    expect(fs.readFileSync(file, 'utf-8').endsWith('\n')).toBe(true);
  });

  it('syncSnapshotToJsonl 对 1k 消息幂等去重', async () => {
    const threadId = 't-dedupe';
    await migrateSnapshotToJsonl({ root, meta, threadId, messages: [] });
    const messages = Array.from({ length: 1000 }, (_, index) => makeMessage(`d-${index}`));
    const first = await syncSnapshotToJsonl({ root, meta, threadId, messages });
    expect(first.appended).toBe(1000);
    const second = await syncSnapshotToJsonl({ root, meta, threadId, messages });
    expect(second.appended).toBe(0);
    const entries = await readSessionEntries(threadFile(threadId));
    expect(entries).toHaveLength(1000);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(1000);
    // info 同步读取器视图不得因增量缓存追加而重复条目
    expect(getCachedSessionEntries(threadId)).toHaveLength(1000);
  });

  it('外部追加改变文件后缓存自动失效并读到最新条目', async () => {
    const threadId = 't-external';
    await migrateSnapshotToJsonl({ root, meta, threadId, messages: [makeMessage('m-0')] });
    const file = threadFile(threadId);
    // info 绕过缓存直接写盘（模拟其他写方）
    fs.appendFileSync(
      file,
      `${JSON.stringify({ id: 'm-ext', parentId: 'm-0', timestamp: 2, kind: 'message', role: 'user', content: '外部' })}\n`,
      'utf8',
    );
    const entries = await readSessionEntries(file);
    expect(entries.map((entry) => entry.id)).toEqual(['m-0', 'm-ext']);
  });

  it('旧路径开关下仍可正常追加与加载', async () => {
    process.env.YUNA_SESSION_PERSIST_LEGACY = '1';
    const threadId = 't-legacy';
    await migrateSnapshotToJsonl({ root, meta, threadId, messages: [makeMessage('m-0')] });
    resetSessionFullReadCount();
    const result = await appendMessageEntry({
      root,
      meta,
      threadId,
      message: makeMessage('m-1'),
    });
    expect(result.ok).toBe(true);
    // info 旧路径每次追加读取全量文件
    expect(readSessionFullReadCount()).toBeGreaterThan(0);
    const loaded = await loadSession({ root, meta, threadId });
    expect(loaded.messages.map((message) => message.id)).toEqual(['m-0', 'm-1']);
  });
});
