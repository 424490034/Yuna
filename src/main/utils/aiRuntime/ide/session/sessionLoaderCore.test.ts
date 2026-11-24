import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  decodeSessionMessageCursor,
  encodeSessionMessageCursor,
  loadSessionMessagesPage,
  loadSessionMessagesReadOnly,
  SessionMessageCursorError,
  visitEntriesFromFileStream,
} from './sessionLoaderCore';
import { writeSessionFile } from './sessionJsonlCore';

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { aiLogger } from '../../../logger';

describe('sessionLoaderCore', () => {
  let dir = '';
  let file = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-session-loader-'));
    file = path.join(dir, 'thread.jsonl');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('流式读取按序 visit（header 剥离、坏行跳过）', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
    ]);
    fs.appendFileSync(file, 'not-json\n');
    fs.appendFileSync(file, `${JSON.stringify({ id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' })}\n`);
    const seen: string[] = [];
    await visitEntriesFromFileStream(file, (entry) => seen.push(entry.id));
    expect(seen).toEqual(['m1', 'm2']);
  });

  it('loadSessionMessagesReadOnly：派生当前视图消息', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' },
    ]);
    const messages = await loadSessionMessagesReadOnly(file);
    expect(messages.map((m) => m.content)).toEqual(['a', 'b']);
  });

  it('loadSessionMessagesReadOnly：文件缺失返回空数组', async () => {
    const messages = await loadSessionMessagesReadOnly(path.join(dir, 'missing.jsonl'));
    expect(messages).toEqual([]);
  });

  it('流式读取：旧版（缺 v）entry 迁移后 visit（type 别名 + ISO 时间戳归一）', async () => {
    fs.writeFileSync(
      file,
      [
        JSON.stringify({ threadId: 't', workspaceKey: 'w', createdAt: 1, title: 'x' }),
        JSON.stringify({ id: 'm1', parentId: null, type: 'message', role: 'user', content: 'a', timestamp: '2026-01-01T00:00:00.000Z' }),
      ].map((line) => `${line}\n`).join(''),
      'utf-8',
    );
    const seen: Array<{ id: string; kind: string; timestamp: number }> = [];
    await visitEntriesFromFileStream(file, (entry) => seen.push({ id: entry.id, kind: entry.kind, timestamp: entry.timestamp }));
    expect(seen).toEqual([{ id: 'm1', kind: 'message', timestamp: Date.parse('2026-01-01T00:00:00.000Z') }]);
  });

  it('流式读取：损坏 header 降级后仍加载后续 entry 并告警', async () => {
    jest.clearAllMocks();
    fs.writeFileSync(
      file,
      `broken-header\n${JSON.stringify({ id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' })}\n`,
      'utf-8',
    );
    const seen: string[] = [];
    await visitEntriesFromFileStream(file, (entry) => seen.push(entry.id));
    expect(seen).toEqual(['m1']);
    expect(aiLogger.warn).toHaveBeenCalledTimes(1);
    const warnText = String((aiLogger.warn as jest.Mock).mock.calls[0]?.[0]);
    expect(warnText).toContain('header');
    expect(warnText).not.toContain('broken-header');
  });

  it('游标分页：按顺序取页且不重复不漏项', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '1' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: '2' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: '3' },
      { id: 'm4', parentId: 'm3', timestamp: 4, kind: 'message', role: 'assistant', content: '4' },
      { id: 'm5', parentId: 'm4', timestamp: 5, kind: 'message', role: 'user', content: '5' },
    ]);
    const collected: string[] = [];
    let cursor: string | undefined;
    for (let index = 0; index < 10; index += 1) {
      const page = await loadSessionMessagesPage(file, {
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      collected.push(...page.messages.map((message) => message.id));
      if (!page.hasMore) {
        expect(page.nextCursor).toBeNull();
        break;
      }
      expect(page.nextCursor).not.toBeNull();
      cursor = page.nextCursor ?? undefined;
    }
    expect(collected).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });

  it('游标分页：追加新消息后继续取页不重复旧消息', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '1' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: '2' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: '3' },
    ]);
    const first = await loadSessionMessagesPage(file, { limit: 2 });
    expect(first.messages.map((message) => message.id)).toEqual(['m1', 'm2']);
    fs.appendFileSync(
      file,
      `${JSON.stringify({ id: 'm4', parentId: 'm3', timestamp: 4, kind: 'message', role: 'assistant', content: '4' })}\n`,
    );
    const rest: string[] = [];
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await loadSessionMessagesPage(file, { limit: 2, cursor });
      rest.push(...page.messages.map((message) => message.id));
      cursor = page.nextCursor;
    }
    expect(rest).toEqual(['m3', 'm4']);
  });

  it('游标分页：非法游标抛错、limit 下界为 1、缺失文件返回空页', async () => {
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '1' },
    ]);
    await expect(loadSessionMessagesPage(file, { limit: 2, cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(
      SessionMessageCursorError,
    );
    expect(() => decodeSessionMessageCursor(encodeSessionMessageCursor({ id: 'm1', index: 1 }))).not.toThrow();
    const page = await loadSessionMessagesPage(file, { limit: 0 });
    expect(page.messages).toHaveLength(1);
    const missing = await loadSessionMessagesPage(path.join(dir, 'missing.jsonl'), { limit: 2 });
    expect(missing).toEqual({ messages: [], nextCursor: null, hasMore: false });
  });

  it('流式读取：载荷非法条目跳过并告警（合法条目照常 visit）', async () => {
    jest.clearAllMocks();
    await writeSessionFile(file, { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 }, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' },
    ]);
    // info 缺 content 的 message entry（载荷非法）
    fs.appendFileSync(file, `${JSON.stringify({ id: 'bad', parentId: 'm1', timestamp: 2, kind: 'message', role: 'user' })}\n`);
    fs.appendFileSync(file, `${JSON.stringify({ id: 'm2', parentId: 'm1', timestamp: 3, kind: 'message', role: 'assistant', content: 'b' })}\n`);
    const seen: string[] = [];
    await visitEntriesFromFileStream(file, (entry) => seen.push(entry.id));
    expect(seen).toEqual(['m1', 'm2']);
    expect(aiLogger.warn).toHaveBeenCalledTimes(1);
    const warnText = String((aiLogger.warn as jest.Mock).mock.calls[0]?.[0]);
    expect(warnText).toContain('bad');
    expect(warnText).toContain('message');
  });
});
