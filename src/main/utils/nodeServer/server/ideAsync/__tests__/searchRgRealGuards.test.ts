/**
 * rg 搜索守卫直测：文件扫描上限、命中额度截断、路径级告警分类。
 * 使用真实 rg 进程与临时工作区，覆盖此前只有间接调用的守卫分支。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { hasOnlyPathWarnings, runRgSearch, runRgSearchStreaming, type RgStreamEvent } from '../searchRgCore';

/** 建临时工作区（真实路径，避免 Windows 短路径干扰） */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'rg-guards-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf-8');
}

describe('rg 搜索守卫', () => {
  let root = '';

  beforeAll(() => {
    root = makeWorkspace();
    for (const name of ['a', 'b', 'c', 'd']) {
      write(root, `${name}.txt`, 'needle one\nneedle two\n');
    }
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('文件扫描数超限后截断并标记 filesCapped', async () => {
    const events: RgStreamEvent[] = [];
    const result = await runRgSearchStreaming(
      {
        directory: root,
        query: 'needle',
        include: ['*.txt'],
        maxFilesScanned: 1,
        maxResults: 1000,
      },
      (event) => events.push(event),
    );
    expect(result.stats.filesCapped).toBe(true);
    expect(result.stats.truncated).toBe(true);
    expect(events.some((event) => event.type === 'done' && event.truncated)).toBe(true);
  });

  it('命中额度上限按行内区间截断', async () => {
    const result = await runRgSearch({
      directory: root,
      query: 'needle',
      include: ['*.txt'],
      maxResults: 1,
    });
    expect(result.error).toBeUndefined();
    expect(result.truncated).toBe(true);
    expect(result.matches.filter((match) => !match.isContext)).toHaveLength(1);
  });

  it('中止信号触发后按取消收尾且不报进程错误', async () => {
    const controller = new AbortController();
    const events: RgStreamEvent[] = [];
    const timer = setTimeout(() => controller.abort(), 1);
    const result = await runRgSearchStreaming(
      {
        directory: root,
        query: 'needle',
        include: ['*.txt'],
      },
      (event) => events.push(event),
      controller.signal,
    );
    clearTimeout(timer);
    expect(result.stats.aborted).toBe(true);
    expect(result.error).toBeUndefined();
    expect(events.some((event) => event.type === 'done')).toBe(true);
  });

  it('纯路径级告警不按进程错误处理', () => {
    expect(hasOnlyPathWarnings('rg: X: No such file or directory (os error 2)')).toBe(true);
    expect(hasOnlyPathWarnings('rg: regex parse error:\n    (')).toBe(false);
    expect(hasOnlyPathWarnings('')).toBe(false);
  });
});
