import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  decodeSessionMessageCursor,
  encodeSessionMessageCursor,
  loadSessionMessagesPage,
  loadSessionMessagesReadOnly,
  readSessionPageMarkerScanCount,
  readSessionPageStaleCursorCount,
  resetSessionPageMarkerScanCount,
  resetSessionPageStaleCursorCount,
  SessionMessageCursorError,
  visitEntriesFromFileStream,
} from './sessionLoaderCore';
import type { SessionEntry } from './sessionEntriesCore';
import { writeSessionFile } from './sessionJsonlCore';
import {
  readViewBreakIndexStats,
  resetViewBreakIndexStats,
  resolveViewBreakIndexPath,
  VIEW_BREAK_INDEX_VERSION,
} from './sessionViewBreakIndex';

// info 顺序消息条目种子（parentId 线性串联，供大文件/分叉场景构造）
function chainEntries(contents: string[]): SessionEntry[] {
  const entries: SessionEntry[] = [];
  let parentId: string | null = null;
  contents.forEach((content, index) => {
    const id = `m${index + 1}`;
    entries.push({
      id,
      parentId,
      timestamp: index + 1,
      kind: 'message',
      role: index % 2 === 0 ? 'user' : 'assistant',
      content,
    });
    parentId = id;
  });
  return entries;
}

// info 会话 header（与既有用例同口径）
const TEST_HEADER = { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 };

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

  it('分页早停：大文件只解析到本页范围，不整文件解析', async () => {
    const total = 2000;
    const contents = Array.from({ length: total }, (_, index) => `内容-${index + 1}-${'x'.repeat(160)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const parseSpy = jest.spyOn(JSON, 'parse');
    try {
      const page = await loadSessionMessagesPage(file, { limit: 3 });
      expect(page.messages.map((message) => message.id)).toEqual(['m1', 'm2', 'm3']);
      expect(page.hasMore).toBe(true);
      // info header 1 次 + 本页 3 条 + 探测下一条 1 次，远小于 2000 条
      expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(8);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('分页早停：游标续页仍只解析到本页范围', async () => {
    const total = 2000;
    const contents = Array.from({ length: total }, (_, index) => `内容-${index + 1}-${'x'.repeat(160)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const first = await loadSessionMessagesPage(file, { limit: 3 });
    expect(first.messages.map((message) => message.id)).toEqual(['m1', 'm2', 'm3']);
    const parseSpy = jest.spyOn(JSON, 'parse');
    try {
      const second = await loadSessionMessagesPage(file, {
        limit: 3,
        cursor: String(first.nextCursor),
      });
      expect(second.messages.map((message) => message.id)).toEqual(['m4', 'm5', 'm6']);
      expect(second.hasMore).toBe(true);
      // info 游标解码 1 次 + header 1 次 + 7 条消息，远小于 2000 条
      expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(12);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('分页：页范围外存在压缩条目时按折叠视图返回（降级全量语义）', async () => {
    const entries = chainEntries(['a', 'b', 'c', 'd', 'e']);
    entries.push({
      id: 'cmp1',
      parentId: 'm5',
      timestamp: 6,
      kind: 'compaction',
      summary: '压缩摘要',
      firstKeptEntryId: 'm3',
      tokensBefore: 100,
    });
    entries.push({ id: 'm6', parentId: 'cmp1', timestamp: 7, kind: 'message', role: 'assistant', content: 'f' });
    await writeSessionFile(file, TEST_HEADER, entries);
    const first = await loadSessionMessagesPage(file, { limit: 2 });
    // info 压缩折叠：m1/m2 被折叠，页首为摘要卡
    expect(first.messages.map((message) => message.id)).toEqual(['cmp1', 'm3']);
    expect(first.hasMore).toBe(true);
    const rest = await loadSessionMessagesPage(file, { limit: 10, cursor: String(first.nextCursor) });
    expect(rest.messages.map((message) => message.id)).toEqual(['m4', 'm5', 'm6']);
    expect(rest.hasMore).toBe(false);
  });

  it('分页：页范围外存在分叉摘要时按折叠视图返回（降级全量语义）', async () => {
    const entries = chainEntries(['a', 'b', 'c']);
    entries.push({ id: 'br1', parentId: 'm1', timestamp: 4, kind: 'branch_summary', summary: '分叉摘要' });
    entries.push({ id: 'm4', parentId: 'br1', timestamp: 5, kind: 'message', role: 'assistant', content: 'd' });
    await writeSessionFile(file, TEST_HEADER, entries);
    const first = await loadSessionMessagesPage(file, { limit: 1 });
    expect(first.messages.map((message) => message.id)).toEqual(['m1']);
    expect(first.hasMore).toBe(true);
    const rest = await loadSessionMessagesPage(file, { limit: 10, cursor: String(first.nextCursor) });
    expect(rest.messages.map((message) => message.id)).toEqual(['br1', 'm4']);
    expect(rest.hasMore).toBe(false);
  });

  it('索引命中：首次构建后分页不再触发标记扫描', async () => {
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    resetSessionPageMarkerScanCount();
    resetViewBreakIndexStats();
    const first = await loadSessionMessagesPage(file, { limit: 3 });
    expect(first.messages.map((message) => message.id)).toEqual(['m1', 'm2', 'm3']);
    expect(first.hasMore).toBe(true);
    // info 首次解析构建索引，全程未走标记扫描
    expect(readSessionPageMarkerScanCount()).toBe(0);
    const buildsAfterFirst = readViewBreakIndexStats().builds;
    expect(buildsAfterFirst).toBeGreaterThanOrEqual(1);
    // info 二次读取精确命中索引：不重建、不扫描
    resetSessionPageMarkerScanCount();
    const second = await loadSessionMessagesPage(file, {
      limit: 3,
      cursor: String(first.nextCursor),
    });
    expect(second.messages.map((message) => message.id)).toEqual(['m4', 'm5', 'm6']);
    expect(readSessionPageMarkerScanCount()).toBe(0);
    expect(readViewBreakIndexStats().builds).toBe(buildsAfterFirst);
    expect(readViewBreakIndexStats().hits).toBeGreaterThanOrEqual(1);
  });

  it('索引缺失：小文件回退标记扫描且分页正确', async () => {
    await writeSessionFile(file, TEST_HEADER, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '1' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: '2' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: '3' },
      { id: 'm4', parentId: 'm3', timestamp: 4, kind: 'message', role: 'assistant', content: '4' },
      { id: 'm5', parentId: 'm4', timestamp: 5, kind: 'message', role: 'user', content: '5' },
    ]);
    resetSessionPageMarkerScanCount();
    const page = await loadSessionMessagesPage(file, { limit: 2 });
    expect(page.messages.map((message) => message.id)).toEqual(['m1', 'm2']);
    expect(page.hasMore).toBe(true);
    // info 无索引时仍走既有剩余字节标记扫描
    expect(readSessionPageMarkerScanCount()).toBeGreaterThan(0);
  });

  it('索引过期：追加压缩条目后重建索引并降级折叠视图', async () => {
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const first = await loadSessionMessagesPage(file, { limit: 2 });
    expect(first.messages.map((message) => message.id)).toEqual(['m1', 'm2']);
    // info 追加压缩条目：文件体积变化使既有索引过期
    fs.appendFileSync(
      file,
      `${JSON.stringify({ id: 'cmp1', parentId: 'm40', timestamp: 900, kind: 'compaction', summary: '压缩摘要', firstKeptEntryId: 'm39', tokensBefore: 100 })}\n`,
    );
    resetSessionPageMarkerScanCount();
    const page = await loadSessionMessagesPage(file, { limit: 2 });
    // info 重建索引后据破坏偏移直接降级，未走剩余字节标记扫描
    expect(readSessionPageMarkerScanCount()).toBe(0);
    // info 压缩折叠：m1~m38 被折叠，页首为摘要卡
    expect(page.messages.map((message) => message.id)).toEqual(['cmp1', 'm39']);
    expect(page.hasMore).toBe(true);
    // info 重建后的索引记录了压缩条目位置
    const rebuilt = JSON.parse(fs.readFileSync(resolveViewBreakIndexPath(file), 'utf-8')) as {
      offsets: number[];
      coveredSize: number;
    };
    expect(rebuilt.offsets).toHaveLength(1);
    expect(rebuilt.coveredSize).toBe(fs.statSync(file).size);
  });

  it('索引命中下多页读取仍无重复漏项', async () => {
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const collected: string[] = [];
    let cursor: string | undefined;
    for (let index = 0; index < 20; index += 1) {
      const page = await loadSessionMessagesPage(file, {
        limit: 4,
        ...(cursor ? { cursor } : {}),
      });
      collected.push(...page.messages.map((message) => message.id));
      if (!page.hasMore) {
        expect(page.nextCursor).toBeNull();
        break;
      }
      cursor = page.nextCursor ?? undefined;
    }
    expect(collected).toEqual(contents.map((_, index) => `m${index + 1}`));
    expect(new Set(collected).size).toBe(collected.length);
  });

  it('索引损坏：分页读取时重建索引并保持正确', async () => {
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    await loadSessionMessagesPage(file, { limit: 2 });
    const indexPath = resolveViewBreakIndexPath(file);
    fs.writeFileSync(indexPath, '{ broken-index', 'utf-8');
    resetViewBreakIndexStats();
    const page = await loadSessionMessagesPage(file, { limit: 2 });
    expect(page.messages.map((message) => message.id)).toEqual(['m1', 'm2']);
    // info 损坏索引被重建为有效结构
    const rebuilt = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as {
      version: number;
      coveredSize: number;
      fingerprint?: string;
    };
    expect(rebuilt.version).toBe(VIEW_BREAK_INDEX_VERSION);
    expect(rebuilt.coveredSize).toBe(fs.statSync(file).size);
    expect(rebuilt.fingerprint).toBeTruthy();
    expect(readViewBreakIndexStats().builds).toBe(1);
  });

  it('游标：文件分页携带源指纹，旧版 v1 游标仍可分页', async () => {
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    resetSessionPageStaleCursorCount();
    const first = await loadSessionMessagesPage(file, { limit: 3 });
    const decoded = decodeSessionMessageCursor(String(first.nextCursor));
    expect(decoded.fingerprint).toBeTruthy();
    // info 旧版 v1 游标（无指纹）仍按 id/下标正常续页
    const legacyCursor = Buffer.from(
      JSON.stringify({ v: 1, id: 'm3', index: 3 }),
      'utf-8',
    ).toString('base64url');
    const second = await loadSessionMessagesPage(file, { limit: 3, cursor: legacyCursor });
    expect(second.messages.map((message) => message.id)).toEqual(['m4', 'm5', 'm6']);
    expect(readSessionPageStaleCursorCount()).toBe(0);
  });

  it('游标：压缩后源指纹失配回退全量扫描并返回正确切片', async () => {
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const first = await loadSessionMessagesPage(file, { limit: 3 });
    const staleCursor = String(first.nextCursor);
    // info 追加重压缩（保留 m38 起），源指纹随之变化
    fs.appendFileSync(
      file,
      `${JSON.stringify({ id: 'cmp1', parentId: 'm40', timestamp: 900, kind: 'compaction', summary: '压缩摘要', firstKeptEntryId: 'm38', tokensBefore: 100 })}\n`,
    );
    resetSessionPageStaleCursorCount();
    const page = await loadSessionMessagesPage(file, { limit: 3, cursor: staleCursor });
    // info 旧游标检测到源指纹失配：禁用早停，回退全量折叠视图切片
    expect(readSessionPageStaleCursorCount()).toBe(1);
    const folded = await loadSessionMessagesReadOnly(file);
    const expectedStart = Math.min(3, folded.length);
    expect(page.messages.map((message) => message.id)).toEqual(
      folded.slice(expectedStart, expectedStart + 3).map((message) => message.id),
    );
    // info 折叠视图首条为摘要卡，不是原始 m4/m5 前缀
    expect(page.messages.map((message) => message.id)).not.toEqual(['m4', 'm5', 'm6']);
  });

  it('游标边界：start==end、越过 EOF、空会话均返回空页', async () => {
    await writeSessionFile(file, TEST_HEADER, [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '1' },
      { id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: '2' },
      { id: 'm3', parentId: 'm2', timestamp: 3, kind: 'message', role: 'user', content: '3' },
    ]);
    const atEnd = encodeSessionMessageCursor({ id: 'm3', index: 3 });
    expect(await loadSessionMessagesPage(file, { limit: 2, cursor: atEnd })).toEqual({
      messages: [],
      nextCursor: null,
      hasMore: false,
    });
    const beyondEof = encodeSessionMessageCursor({ id: 'ghost', index: 999 });
    expect(await loadSessionMessagesPage(file, { limit: 2, cursor: beyondEof })).toEqual({
      messages: [],
      nextCursor: null,
      hasMore: false,
    });
    const emptyFile = path.join(dir, 'empty.jsonl');
    await writeSessionFile(emptyFile, TEST_HEADER, []);
    expect(await loadSessionMessagesPage(emptyFile, { limit: 2 })).toEqual({
      messages: [],
      nextCursor: null,
      hasMore: false,
    });
    // info 大文件（索引命中路径）同样遵守 start==end 与越过 EOF 边界
    const contents = Array.from({ length: 40 }, (_, index) => `内容-${index + 1}-${'x'.repeat(120)}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const largeEnd = encodeSessionMessageCursor({ id: 'm40', index: 40 });
    expect(await loadSessionMessagesPage(file, { limit: 2, cursor: largeEnd })).toEqual({
      messages: [],
      nextCursor: null,
      hasMore: false,
    });
    const largeBeyond = encodeSessionMessageCursor({ id: 'ghost', index: 999 });
    expect(await loadSessionMessagesPage(file, { limit: 2, cursor: largeBeyond })).toEqual({
      messages: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  it('旧全量路径：loadSessionMessagesReadOnly 仍返回全部消息', async () => {
    const total = 200;
    const contents = Array.from({ length: total }, (_, index) => `消息-${index + 1}`);
    await writeSessionFile(file, TEST_HEADER, chainEntries(contents));
    const messages = await loadSessionMessagesReadOnly(file);
    expect(messages).toHaveLength(total);
    expect(messages[0]?.id).toBe('m1');
    expect(messages[total - 1]?.id).toBe(`m${total}`);
  });
});
