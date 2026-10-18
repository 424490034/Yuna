import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  SESSION_HEADER_SLOT_BYTES,
  appendEntries,
  encodeHeaderLine,
  parseHeaderLine,
  readEntries,
  writeSessionFile,
} from './sessionJsonlCore';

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

  it('写失败回滚到原长度（不残留半截）', async () => {
    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
    const before = fs.statSync(file).size;
    // info 传不可序列化循环对象触发写入异常
    const cyclic: Record<string, unknown> = { id: 'bad', parentId: null, timestamp: 1, kind: 'custom' };
    cyclic.self = cyclic;
    const r = await appendEntries(file, [cyclic as never]);
    expect(r.ok).toBe(false);
    expect(fs.statSync(file).size).toBe(before);
  });
});
