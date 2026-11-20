import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  SESSION_FILE_VERSION,
  SESSION_HEADER_SLOT_BYTES,
  appendEntries,
  appendEntriesGuarded,
  encodeHeaderLine,
  parseHeaderLine,
  parseHeaderLineSafe,
  readEntries,
  readSessionSnapshot,
  writeSessionFile,
} from './sessionJsonlCore';

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { aiLogger } from '../../../logger';

describe('sessionJsonlCore', () => {
  let dir = '';
  let file = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-session-jsonl-'));
    file = path.join(dir, 'thread.jsonl');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('encodeHeaderLine / parseHeaderLine：title slot 定宽 256 字节恒等', () => {
    const line = encodeHeaderLine({ threadId: 't1', workspaceKey: 'w', title: '标题', createdAt: 1 });
    // info 去尾随换行后：JSON 对象 + 定宽 title slot
    expect(line.endsWith('\n')).toBe(true);
    const parsed = parseHeaderLine(line);
    expect(parsed.threadId).toBe('t1');
    expect(parsed.title).toBe('标题');
    // info title slot 字节数恒等（含 padding）
    const titleSlotBytes = Buffer.byteLength(parsed.rawTitle ?? '', 'utf-8');
    expect(titleSlotBytes).toBe(SESSION_HEADER_SLOT_BYTES);
  });

  it('encodeHeaderLine：header 携带当前会话文件版本', () => {
    const line = encodeHeaderLine({ threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 });
    expect(JSON.parse(line).v).toBe(SESSION_FILE_VERSION);
    expect(parseHeaderLine(line).version).toBe(SESSION_FILE_VERSION);
  });

  it('parseHeaderLine：v 缺省或非法视为版本 0（旧版会话）', () => {
    const legacy = parseHeaderLine(JSON.stringify({ threadId: 't1', workspaceKey: 'w', createdAt: 1, title: 'x' }));
    expect(legacy.version).toBe(0);
    const invalid = parseHeaderLine(JSON.stringify({ v: 'x', threadId: 't1', workspaceKey: 'w', createdAt: 1, title: 'x' }));
    expect(invalid.version).toBe(0);
  });

  it('parseHeaderLine：前向版本号原样保留', () => {
    const forward = parseHeaderLine(JSON.stringify({ v: 2, threadId: 't1', workspaceKey: 'w', createdAt: 1, title: 'x' }));
    expect(forward.version).toBe(2);
  });

  it('parseHeaderLineSafe：损坏 header 返回 version 0、空 threadId 与 damaged 标记', () => {
    const degraded = parseHeaderLineSafe('not-a-header');
    expect(degraded).toMatchObject({ version: 0, threadId: '', workspaceKey: '', createdAt: 0, damaged: true });
    const legacy = parseHeaderLineSafe(JSON.stringify({ threadId: 't1', workspaceKey: 'w', createdAt: 1, title: 'x' }));
    expect(legacy.damaged).toBe(false);
    expect(legacy.threadId).toBe('t1');
  });

  it('readEntries：损坏 header 不抛错，后续 entry 仍加载并告警', async () => {
    jest.clearAllMocks();
    fs.writeFileSync(
      file,
      `not-a-header\n${JSON.stringify({ id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' })}\n`,
      'utf-8',
    );
    const read = await readEntries(file);
    expect(read.header).toMatchObject({ version: 0, threadId: '', damaged: true });
    expect(read.entries.map((entry) => entry.id)).toEqual(['e1']);
    expect(aiLogger.warn).toHaveBeenCalledTimes(1);
    const warnText = String((aiLogger.warn as jest.Mock).mock.calls[0]?.[0]);
    expect(warnText).toContain('header');
    expect(warnText).not.toContain('not-a-header');
  });

  it('readSessionSnapshot：损坏 header 不抛错且按 entry 条数计版本', async () => {
    fs.writeFileSync(
      file,
      `not-a-header\n${JSON.stringify({ id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' })}\n`,
      'utf-8',
    );
    const snapshot = await readSessionSnapshot(file);
    expect(snapshot.version).toBe(1);
    expect(snapshot.sizeBytes).toBe(fs.statSync(file).size);
  });

  it('readEntries：正常 header 不带 damaged 标记且不告警', async () => {
    jest.clearAllMocks();
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const read = await readEntries(file);
    expect(read.header.damaged).toBe(false);
    expect(aiLogger.warn).not.toHaveBeenCalled();
  });

  it('readEntries：返回 header 版本与文件体积基线（无额外 IO）', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const read = await readEntries(file);
    expect(read.header.version).toBe(SESSION_FILE_VERSION);
    expect(read.sizeBytes).toBe(fs.statSync(file).size);
  });

  it('写两条 entry 读回顺序一致', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const r = await appendEntries(file, [
      { id: 'e1', parentId: undefined, timestamp: 1, kind: 'message', role: 'user', content: 'a' } as never,
      { id: 'e2', parentId: 'e1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' } as never,
    ]);
    expect(r.ok).toBe(true);
    const read = await readEntries(file);
    expect(read.entries.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(read.tornTail).toBe(false);
  });

  it('尾行半截 JSON → tornTail=true 且丢弃该行', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    fs.appendFileSync(file, '{"id":"e1","parentId":null,"timestamp":1,"kind":"message","role":"user","content":"a"}\n');
    fs.appendFileSync(file, '{"id":"e2","parentId":"e1","timestamp":2,"kind":"mess');
    const read = await readEntries(file);
    expect(read.entries.map((e) => e.id)).toEqual(['e1']);
    expect(read.tornTail).toBe(true);
  });

  it('空文件（无 header）读报错', async () => {
    fs.writeFileSync(file, '', 'utf-8');
    await expect(readEntries(file)).rejects.toThrow();
  });

  it('循环引用降级写入（不阻断整批落盘）', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const before = fs.statSync(file).size;
    // info 循环引用经降级投影后丢弃自引用字段，entry 其余字段正常落盘
    const cyclic: Record<string, unknown> = { id: 'bad', parentId: null, timestamp: 1, kind: 'custom' };
    cyclic.self = cyclic;
    const r = await appendEntries(file, [cyclic as never]);
    expect(r.ok).toBe(true);
    expect(fs.statSync(file).size).toBeGreaterThan(before);
    const read = await readEntries(file);
    expect(read.entries.map((entry) => entry.id)).toEqual(['bad']);
    expect(read.entries[0].self).toBeUndefined();
  });

  it('磁盘 IO 失败仍回滚（不残留半截）', async () => {
    // info 目标为目录：open('a') 抛错走回滚分支
    const dirPath = path.join(dir, 'as-directory');
    fs.mkdirSync(dirPath);
    const r = await appendEntries(dirPath, [
      { id: 'e1', parentId: null, timestamp: 1, kind: 'message', content: 'a' } as never,
    ]);
    expect(r.ok).toBe(false);
  });

  it('快照校验：外部追加后旧快照写入被判冲突且不落盘', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const stale = await readSessionSnapshot(file);
    // info 模拟另一写方在快照之后追加 entry
    await appendEntries(file, [
      { id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' } as never,
    ]);
    const conflicted = await appendEntriesGuarded({
      file,
      entries: [{ id: 'e2', parentId: 'e1', timestamp: 2, kind: 'message', role: 'assistant', content: 'b' } as never],
      expected: stale,
    });
    expect(conflicted.ok).toBe(false);
    expect(conflicted.conflict).toBe(true);
    expect(conflicted.check?.reason).toBe('size-mismatch');
    const read = await readEntries(file);
    expect(read.entries.map((entry) => entry.id)).toEqual(['e1']);
  });

  it('快照校验：一致时正常追加并推进版本', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const snapshot = await readSessionSnapshot(file);
    const appended = await appendEntriesGuarded({
      file,
      entries: [{ id: 'e1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' } as never],
      expected: snapshot,
    });
    expect(appended.ok).toBe(true);
    const next = await readSessionSnapshot(file);
    expect(next.version).toBe(snapshot.version + 1);
    expect(next.sizeBytes).toBeGreaterThan(snapshot.sizeBytes);
  });
});
