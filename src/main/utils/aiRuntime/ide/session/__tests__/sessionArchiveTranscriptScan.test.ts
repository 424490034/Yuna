/**
 * archive 转录有界扫描测试：扫描顺序、坏行计数、提前停止与有界读取
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { SessionEntry } from '../sessionEntriesCore';
import { encodeHeaderLine } from '../sessionJsonlCore';
import { resolveArchiveTranscriptFile } from '../sessionArchiveTranscriptReader';
import {
  scanArchiveTranscriptEntries,
  type ArchiveTranscriptScanResult,
} from '../sessionArchiveTranscriptScan';
import { sessionFilePath } from '../sessionStoreCore';
import {
  assistantEntry,
  userEntry,
  writeSession,
  type FixtureEntry,
} from './helpers/archiveTranscriptFixture';

/** 扫描分块字节数（与扫描实现保持同口径） */
const CHUNK_BYTES = 64 * 1024;

/** 每个用例独立临时根 */
async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-transcript-scan-'));
}

/** 构造指定轮数的会话正文 */
function manyTurns(count: number, longText: string): FixtureEntry[] {
  const entries: FixtureEntry[] = [];
  for (let index = 1; index <= count; index += 1) {
    entries.push(userEntry(`u${index}`, index * 2, `第${index}轮用户 ${longText}`));
    entries.push(
      assistantEntry({ id: `a${index}`, at: index * 2 + 1, content: `第${index}轮回答 ${longText}` }),
    );
  }
  return entries;
}

/** 提取消息正文（非消息 entry 返回空串） */
function contentOf(entry: SessionEntry): string {
  return entry.kind === 'message' ? entry.content : '';
}

/** 统计用户轮次边界条目数 */
function countUserTurns(entries: readonly SessionEntry[]): number {
  return entries.filter((entry) => entry.kind === 'message' && entry.role === 'user').length;
}

/** 按定位结果执行一次有界扫描 */
async function scanBody(input: {
  root: string;
  threadId: string;
  direction: 'forward' | 'reverse';
  maxScanBytes: number;
  stopAfterUserTurns?: number;
}): Promise<ArchiveTranscriptScanResult> {
  const resolved = await resolveArchiveTranscriptFile({
    id: input.threadId,
    sessionsRoot: input.root,
    workspaceKey: 'ws',
  });
  return scanArchiveTranscriptEntries({
    file: resolved.file,
    headerVersion: resolved.header.version,
    headerEnd: resolved.headerEnd,
    sizeBytes: resolved.sizeBytes,
    direction: input.direction,
    maxScanBytes: input.maxScanBytes,
    ...(input.stopAfterUserTurns !== undefined
      ? { stopAfterUserTurns: input.stopAfterUserTurns }
      : {}),
  });
}

describe('scanArchiveTranscriptEntries', () => {
  let root = '';

  beforeEach(async () => {
    root = await makeRoot();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('正向扫描按时间正序返回，最旧在前', async () => {
    await writeSession({ root, threadId: 'forward', entries: manyTurns(4, '短内容') });
    const scan = await scanBody({ root, threadId: 'forward', direction: 'forward', maxScanBytes: 4 * 1024 * 1024 });
    expect(contentOf(scan.entries[0])).toContain('第1轮用户');
    expect(contentOf(scan.entries[1])).toContain('第1轮回答');
    expect(contentOf(scan.entries[scan.entries.length - 1])).toContain('第4轮回答');
    expect(scan.truncated).toBe(false);
  });

  it('反向扫描按时间倒序返回，最新在前', async () => {
    await writeSession({ root, threadId: 'reverse', entries: manyTurns(4, '短内容') });
    const scan = await scanBody({ root, threadId: 'reverse', direction: 'reverse', maxScanBytes: 4 * 1024 * 1024 });
    expect(contentOf(scan.entries[0])).toContain('第4轮回答');
    expect(contentOf(scan.entries[1])).toContain('第4轮用户');
    expect(contentOf(scan.entries[scan.entries.length - 1])).toContain('第1轮用户');
    expect(scan.truncated).toBe(false);
  });

  it('大文件反向扫描只读预算窗口，不全量读入', async () => {
    const longText = '内容'.repeat(300);
    await writeSession({ root, threadId: 'big', entries: manyTurns(60, longText) });
    const resolved = await resolveArchiveTranscriptFile({ id: 'big', sessionsRoot: root, workspaceKey: 'ws' });
    const scan = await scanBody({ root, threadId: 'big', direction: 'reverse', maxScanBytes: CHUNK_BYTES });
    expect(scan.bytesRead).toBeLessThanOrEqual(CHUNK_BYTES);
    expect(scan.bytesRead).toBeLessThan(resolved.sizeBytes);
    expect(scan.truncated).toBe(true);
    expect(scan.entries.length).toBeGreaterThan(0);
    expect(contentOf(scan.entries[0])).toContain('第60轮回答');
  });

  it('正向扫描收集到指定用户轮数即停止', async () => {
    await writeSession({ root, threadId: 'stop-forward', entries: manyTurns(6, '短内容') });
    const resolved = await resolveArchiveTranscriptFile({
      id: 'stop-forward',
      sessionsRoot: root,
      workspaceKey: 'ws',
    });
    const scan = await scanBody({
      root,
      threadId: 'stop-forward',
      direction: 'forward',
      maxScanBytes: 4 * 1024 * 1024,
      stopAfterUserTurns: 2,
    });
    expect(countUserTurns(scan.entries)).toBe(2);
    expect(contentOf(scan.entries[scan.entries.length - 1])).toContain('第2轮用户');
    expect(scan.entries.map(contentOf).join('\n')).not.toContain('第3轮');
    expect(scan.truncated).toBe(true);
    expect(scan.bytesRead).toBeLessThan(resolved.sizeBytes);
  });

  it('反向扫描收集到指定用户轮数即停止', async () => {
    await writeSession({ root, threadId: 'stop-reverse', entries: manyTurns(6, '短内容') });
    const scan = await scanBody({
      root,
      threadId: 'stop-reverse',
      direction: 'reverse',
      maxScanBytes: 4 * 1024 * 1024,
      stopAfterUserTurns: 1,
    });
    expect(scan.entries).toHaveLength(2);
    expect(countUserTurns(scan.entries)).toBe(1);
    expect(contentOf(scan.entries[0])).toContain('第6轮回答');
    expect(contentOf(scan.entries[1])).toContain('第6轮用户');
    expect(scan.truncated).toBe(true);
  });

  it('坏行跳过并计数，合法条目保留', async () => {
    const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 'corrupt' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    const header = encodeHeaderLine({
      threadId: 'corrupt',
      workspaceKey: 'ws',
      title: '坏行',
      createdAt: 1,
    });
    const body = [
      JSON.stringify(userEntry('u1', 1, '合法用户消息')),
      '不是 JSON',
      JSON.stringify(assistantEntry({ id: 'a1', at: 2, content: '合法回答' })),
      '',
    ].join('\n');
    await fs.writeFile(file, `${header}${body}`, 'utf8');
    const scan = await scanBody({ root, threadId: 'corrupt', direction: 'forward', maxScanBytes: 4 * 1024 * 1024 });
    expect(scan.corruptLines).toBe(1);
    expect(countUserTurns(scan.entries)).toBe(1);
    expect(contentOf(scan.entries[0])).toContain('合法用户消息');
    expect(contentOf(scan.entries[scan.entries.length - 1])).toContain('合法回答');
  });

  it('反向扫描把末尾截断行计为坏行而不产生幽灵条目', async () => {
    const file = sessionFilePath({ root, workspaceKey: 'ws', threadId: 'tail' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    const header = encodeHeaderLine({
      threadId: 'tail',
      workspaceKey: 'ws',
      title: '末尾截断',
      createdAt: 1,
    });
    const body = [
      JSON.stringify(userEntry('u1', 1, '第1轮用户')),
      JSON.stringify(assistantEntry({ id: 'a1', at: 2, content: '第1轮回答' })),
    ].join('\n');
    await fs.writeFile(file, `${header}${body}\n{"id":"broken"`, 'utf8');
    const scan = await scanBody({ root, threadId: 'tail', direction: 'reverse', maxScanBytes: 4 * 1024 * 1024 });
    expect(scan.corruptLines).toBe(1);
    expect(scan.entries).toHaveLength(2);
    expect(contentOf(scan.entries[0])).toContain('第1轮回答');
    expect(contentOf(scan.entries[1])).toContain('第1轮用户');
  });
});
