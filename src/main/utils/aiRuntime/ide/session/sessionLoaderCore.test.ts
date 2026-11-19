import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { loadSessionMessagesReadOnly, visitEntriesFromFileStream } from './sessionLoaderCore';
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
