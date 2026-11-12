import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { readContextNotes } from './contextNotesCore';
import { deriveCurrentView } from './sessionContextCore';
import {
  appendContextNotesEntry,
  appendMessageEntry,
  appendNewContextBoundary,
  readSessionEntries,
  sessionFilePath,
  type SessionThreadMeta,
} from './sessionStoreCore';

/** 线程元数据（存储路径组成） */
const meta: SessionThreadMeta = { workspaceKey: 'wk', title: '上下文段测试', createdAt: 1 };

describe('会话笔记与新上下文段持久化', () => {
  let root = '';
  let threadId = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-context-notes-'));
    threadId = 'thread-notes';
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  /** 读取当前线程落盘条目 */
  async function readEntries() {
    const file = sessionFilePath({ root, workspaceKey: meta.workspaceKey, threadId });
    return readSessionEntries(file);
  }

  it('笔记写入后可从当前段读取', async () => {
    await appendMessageEntry({ root, meta, threadId, message: { id: 'm1', role: 'user', content: '开始' } });
    const written = await appendContextNotesEntry({ root, meta, threadId, text: '第一版笔记' });
    expect(written.ok).toBe(true);
    expect(written.segmentId).toBe('root');

    const view = readContextNotes(await readEntries());
    expect(view.current?.text).toBe('第一版笔记');
    expect(view.archived).toEqual([]);
  });

  it('切换上下文段后视图从新段开始，旧段笔记仍可读取', async () => {
    await appendMessageEntry({ root, meta, threadId, message: { id: 'm1', role: 'user', content: '旧段用户消息' } });
    await appendMessageEntry({ root, meta, threadId, message: { id: 'm2', role: 'assistant', content: '旧段助手消息' } });
    await appendContextNotesEntry({ root, meta, threadId, text: '旧段笔记' });

    const boundary = await appendNewContextBoundary({
      root,
      meta,
      threadId,
      summary: '旧段归档摘要',
    });
    expect(boundary.ok).toBe(true);
    expect(boundary.branchEntryId).not.toBe('');
    expect(boundary.resetEntryId).not.toBe('');

    await appendMessageEntry({ root, meta, threadId, message: { id: 'm3', role: 'user', content: '新段用户消息' } });
    const secondNote = await appendContextNotesEntry({ root, meta, threadId, text: '新段笔记' });
    expect(secondNote.segmentId).toBe(boundary.resetEntryId);

    const entries = await readEntries();
    const view = readContextNotes(entries);
    expect(view.current?.text).toBe('新段笔记');
    expect(view.archived.map((revision) => revision.text)).toEqual(['旧段笔记']);

    // info 当前视图在边界处清空，仅保留边界后的新段消息
    const currentMessages = deriveCurrentView(entries).messages.map((item) => item.content);
    expect(currentMessages).toEqual(['新段用户消息']);
  });
});
