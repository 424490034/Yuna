import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { SessionEntry } from './sessionEntriesCore';
import { writeSessionFile } from './sessionJsonlCore';
import {
  readViewBreakIndex,
  readViewBreakIndexStats,
  rebuildViewBreakIndex,
  resetViewBreakIndexStats,
  resolveViewBreakIndexHint,
  resolveViewBreakIndexPath,
  scanViewBreakOffsets,
  VIEW_BREAKING_MARKERS,
  VIEW_BREAK_INDEX_VERSION,
} from './sessionViewBreakIndex';

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// info 会话 header（无标记）
const TEST_HEADER = { threadId: 't', workspaceKey: 'w', title: 'x', createdAt: 1 };

// info 构造线性消息链（可带填充内容抬高文件体积）
function chainEntries(count: number, pad: number): SessionEntry[] {
  const entries: SessionEntry[] = [];
  let parentId: string | null = null;
  for (let index = 1; index <= count; index += 1) {
    const id = `m${index}`;
    entries.push({
      id,
      parentId,
      timestamp: index,
      kind: 'message',
      role: index % 2 === 0 ? 'assistant' : 'user',
      content: `内容-${index}-${'x'.repeat(pad)}`,
    });
    parentId = id;
  }
  return entries;
}

// info 构造覆盖全部破坏 kind 的条目（挂在线性链末尾）
function viewBreakEntries(parentId: string): SessionEntry[] {
  return [
    { id: 'cmp1', parentId, timestamp: 900, kind: 'compaction', summary: '摘要', firstKeptEntryId: parentId, tokensBefore: 10 },
    { id: 'br1', parentId: 'cmp1', timestamp: 901, kind: 'branch_summary', summary: '分叉' },
    { id: 'rs1', parentId: 'br1', timestamp: 902, kind: 'reset_boundary' },
    { id: 'bt1', parentId: 'rs1', timestamp: 903, kind: 'budget_trim', changes: [] },
    { id: 'mu1', parentId: 'bt1', timestamp: 904, kind: 'model_usage', activeLeafId: 'bt1' },
  ];
}

describe('sessionViewBreakIndex', () => {
  let dir = '';
  let file = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-viewbreak-index-'));
    file = path.join(dir, 'thread.jsonl');
    resetViewBreakIndexStats();
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('scanViewBreakOffsets：按行起始偏移记录破坏条目并跳过 header', () => {
    const header = `${JSON.stringify({ v: 1, threadId: 't', workspaceKey: 'w', title: '"compaction"', createdAt: 1 })}\n`;
    const m1 = `${JSON.stringify({ id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' })}\n`;
    const cmp = `${JSON.stringify({ id: 'cmp1', parentId: 'm1', timestamp: 2, kind: 'compaction', summary: 's', firstKeptEntryId: 'm1', tokensBefore: 1 })}\n`;
    const m2 = `${JSON.stringify({ id: 'm2', parentId: 'cmp1', timestamp: 3, kind: 'message', role: 'assistant', content: 'b' })}\n`;
    const buffer = Buffer.from(header + m1 + cmp + m2, 'utf-8');
    const result = scanViewBreakOffsets(buffer);
    expect(result.coveredSize).toBe(buffer.length);
    // info header 内的标记不计入（跳过首行）
    expect(result.offsets).toEqual([Buffer.byteLength(header + m1, 'utf-8')]);
    const markerLine = buffer.subarray(result.offsets[0]).toString('utf-8');
    expect(markerLine.includes('"compaction"')).toBe(true);
  });

  it('scanViewBreakOffsets：尾行未闭合时 coveredSize 停在最后一个换行', () => {
    const text = '{"v":1}\nline1\npartial-line-without-newline';
    const buffer = Buffer.from(text, 'utf-8');
    const result = scanViewBreakOffsets(buffer);
    expect(result.coveredSize).toBe(Buffer.byteLength('{"v":1}\nline1\n', 'utf-8'));
    expect(result.coveredSize).toBeLessThan(buffer.length);
  });

  it('rebuildViewBreakIndex：记录全部破坏条目位置并落盘有效索引', async () => {
    const entries = chainEntries(3, 0);
    const breaks = viewBreakEntries('m3');
    await writeSessionFile(file, TEST_HEADER, [...entries, ...breaks]);
    const record = await rebuildViewBreakIndex(file);
    expect(record).not.toBeNull();
    expect(record?.version).toBe(VIEW_BREAK_INDEX_VERSION);
    expect(record?.offsets).toHaveLength(breaks.length);
    // info 偏移升序且逐行命中标记
    const buffer = fs.readFileSync(file);
    let previous = -1;
    for (const offset of record?.offsets ?? []) {
      expect(offset).toBeGreaterThan(previous);
      previous = offset;
      const lineEnd = buffer.indexOf(0x0a, offset);
      const line = buffer.subarray(offset, lineEnd).toString('utf-8');
      expect(VIEW_BREAKING_MARKERS.some((marker) => line.includes(marker))).toBe(true);
    }
    // info 落盘索引可被读取
    const persisted = await readViewBreakIndex(file);
    expect(persisted?.offsets).toEqual(record?.offsets);
    expect(fs.existsSync(resolveViewBreakIndexPath(file))).toBe(true);
  });

  it('resolveViewBreakIndexHint：精确命中复用索引、不再重建', async () => {
    await writeSessionFile(file, TEST_HEADER, chainEntries(40, 120));
    const first = await rebuildViewBreakIndex(file);
    expect(first?.offsets).toEqual([]);
    resetViewBreakIndexStats();
    const hint = await resolveViewBreakIndexHint(file);
    expect(hint).toMatchObject({ maxOffset: -1 });
    expect(readViewBreakIndexStats()).toEqual({ builds: 0, hits: 1 });
  });

  it('resolveViewBreakIndexHint：过期（追加破坏条目）时重建索引', async () => {
    await writeSessionFile(file, TEST_HEADER, chainEntries(40, 120));
    await rebuildViewBreakIndex(file);
    fs.appendFileSync(
      file,
      `${JSON.stringify({ id: 'cmp1', parentId: 'm40', timestamp: 900, kind: 'compaction', summary: 's', firstKeptEntryId: 'm40', tokensBefore: 1 })}\n`,
    );
    resetViewBreakIndexStats();
    const hint = await resolveViewBreakIndexHint(file);
    expect(hint?.maxOffset).toBeGreaterThan(0);
    expect(readViewBreakIndexStats().builds).toBe(1);
    const persisted = await readViewBreakIndex(file);
    expect(persisted?.offsets).toHaveLength(1);
  });

  it('resolveViewBreakIndexHint：索引损坏时重建', async () => {
    await writeSessionFile(file, TEST_HEADER, chainEntries(40, 120));
    await rebuildViewBreakIndex(file);
    fs.writeFileSync(resolveViewBreakIndexPath(file), '{ not-valid-json', 'utf-8');
    resetViewBreakIndexStats();
    const hint = await resolveViewBreakIndexHint(file);
    expect(hint).toMatchObject({ maxOffset: -1 });
    expect(readViewBreakIndexStats().builds).toBe(1);
    const persisted = await readViewBreakIndex(file);
    expect(persisted?.version).toBe(VIEW_BREAK_INDEX_VERSION);
  });

  it('resolveViewBreakIndexHint：小文件不建索引、回退既有扫描', async () => {
    await writeSessionFile(file, TEST_HEADER, chainEntries(2, 0));
    resetViewBreakIndexStats();
    const hint = await resolveViewBreakIndexHint(file);
    expect(hint).toBeNull();
    expect(readViewBreakIndexStats()).toEqual({ builds: 0, hits: 0 });
    expect(fs.existsSync(resolveViewBreakIndexPath(file))).toBe(false);
  });

  it('rebuildViewBreakIndex：半写尾行不落盘索引', async () => {
    await writeSessionFile(file, TEST_HEADER, chainEntries(3, 0));
    fs.appendFileSync(file, '{"id":"torn"');
    const record = await rebuildViewBreakIndex(file);
    expect(record).toBeNull();
    expect(fs.existsSync(resolveViewBreakIndexPath(file))).toBe(false);
  });
});
