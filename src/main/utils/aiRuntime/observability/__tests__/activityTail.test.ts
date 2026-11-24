/**
 * @jest-environment node
 */
// info activityTail 单元测试
// info 覆盖：尾部区间定位、增量追加、半行拼接、截断/轮转、CRLF 偏移、文件缺失降级

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { IncrementalJsonlTail } from '../activityTail';

// info 当前用例临时目录
let tempDir: string | null = null;

// info 创建临时目录并返回其中的文件路径
async function createTempFile(name: string, content: string): Promise<string> {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'activity-tail-'));
  const filePath = path.join(tempDir, name);
  await fs.writeFile(filePath, content, 'utf8');
  return filePath;
}

describe('IncrementalJsonlTail', () => {
  afterEach(async () => {
    jest.restoreAllMocks();
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  // info 首次读取只取尾部区间，且丢弃起始处的半行残片
  it('首次读取只取尾部区间并丢弃半行残片', async () => {
    // info 每行 18 字节；6 行共 108 字节，从第 76 字节起读会落在行中间
    const lines = Array.from({ length: 6 }, (_, index) => `line-${index}-xxxxxxxxxx`);
    const filePath = await createTempFile('tail.jsonl', `${lines.join('\n')}\n`);
    const tail = new IncrementalJsonlTail({ initialTailBytes: 32, maxLines: 10 });

    const result = await tail.readWindow(filePath);

    expect(result.reset).toBe(true);
    expect(result.lines).toEqual(['line-5-xxxxxxxxxx']);
    expect(result.added).toBe(1);
  });

  // info 真实读取走 open + 定位读，不再整文件 readFile
  it('真实读取使用定位读而非整文件读取', async () => {
    const filePath = await createTempFile('precise.jsonl', 'first\nsecond\n');
    const readFileSpy = jest.spyOn(fs, 'readFile');
    const openSpy = jest.spyOn(fs, 'open');
    const tail = new IncrementalJsonlTail({ initialTailBytes: 1024 });

    const result = await tail.readWindow(filePath);

    expect(result.lines).toEqual(['first', 'second']);
    expect(readFileSpy).not.toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  // info 增量追加时读取起点等于上次已读水位，不从头重扫
  it('增量追加读取区间从上次水位开始', async () => {
    const tail = new IncrementalJsonlTail({ maxLines: 10 });
    const ranges: Array<[number, number]> = [];
    const contents = ['a\nb\n', 'a\nb\nc\nd\n'];

    const reader = (start: number, end: number): Promise<Buffer> => {
      ranges.push([start, end]);
      return Promise.resolve(Buffer.from(contents[ranges.length - 1]).subarray(start, end));
    };

    const first = await tail.readWindowWithStat('memory.jsonl', { size: 4, mtimeMs: 1 }, reader);
    expect(first.lines).toEqual(['a', 'b']);
    expect(ranges[0]).toEqual([0, 4]);

    const second = await tail.readWindowWithStat('memory.jsonl', { size: 8, mtimeMs: 2 }, reader);
    expect(second.added).toBe(2);
    expect(second.lines).toEqual(['a', 'b', 'c', 'd']);
    expect(ranges[1]).toEqual([4, 8]);
  });

  // info 半行跨轮次保留，追加补齐后不丢行且偏移不漂移
  it('半行跨轮次拼接且偏移不漂移', async () => {
    const filePath = await createTempFile('partial.jsonl', 'part');
    const tail = new IncrementalJsonlTail({ maxLines: 10 });

    const first = await tail.readWindow(filePath);
    expect(first.lines).toEqual([]);
    expect(first.added).toBe(0);

    await fs.appendFile(filePath, 'ial\nnext\n', 'utf8');
    const second = await tail.readWindow(filePath);
    expect(second.lines).toEqual(['partial', 'next']);
    expect(second.added).toBe(2);

    await fs.appendFile(filePath, 'last\n', 'utf8');
    const third = await tail.readWindow(filePath);
    expect(third.lines).toEqual(['partial', 'next', 'last']);
    expect(third.added).toBe(1);
  });

  // info 截断后窗口重置，不保留旧文件内容
  it('截断后重置窗口', async () => {
    const filePath = await createTempFile('truncate.jsonl', 'one\ntwo\nthree\n');
    const tail = new IncrementalJsonlTail({ maxLines: 10 });
    await tail.readWindow(filePath);

    await fs.writeFile(filePath, 'new\n', 'utf8');
    const result = await tail.readWindow(filePath);

    expect(result.reset).toBe(true);
    expect(result.lines).toEqual(['new']);
    expect(result.added).toBe(1);
  });

  // info 文件标识变化时按轮转处理
  it('文件标识变化触发轮转重置', async () => {
    const tail = new IncrementalJsonlTail({ maxLines: 10 });
    const readerFor = (content: string) => (start: number, end: number): Promise<Buffer> =>
      Promise.resolve(Buffer.from(content).subarray(start, end));

    const first = await tail.readWindowWithStat(
      'rotate.jsonl',
      { size: 8, mtimeMs: 1, identity: 'dev:1' },
      readerFor('aaa\nbbb\n'),
    );
    expect(first.lines).toEqual(['aaa', 'bbb']);

    const second = await tail.readWindowWithStat(
      'rotate.jsonl',
      { size: 8, mtimeMs: 2, identity: 'dev:2' },
      readerFor('ccc\nddd\n'),
    );
    expect(second.reset).toBe(true);
    expect(second.lines).toEqual(['ccc', 'ddd']);
  });

  // info CRLF 行按真实字节推进，追加后不丢行
  it('CRLF 行按字节精确推进', async () => {
    const filePath = await createTempFile('crlf.jsonl', 'a\r\nb\r\n');
    const tail = new IncrementalJsonlTail({ maxLines: 10 });

    const first = await tail.readWindow(filePath);
    expect(first.lines).toEqual(['a', 'b']);

    await fs.appendFile(filePath, 'c\r\n', 'utf8');
    const second = await tail.readWindow(filePath);
    expect(second.lines).toEqual(['a', 'b', 'c']);
    expect(second.added).toBe(1);
  });

  // info 大文件只返回尾部窗口，不把全文纳入行窗口
  it('大文件只返回尾部窗口', async () => {
    const lines = Array.from({ length: 2000 }, (_, index) => `row-${index}-${'x'.repeat(20)}`);
    const filePath = await createTempFile('large.jsonl', `${lines.join('\n')}\n`);
    const tail = new IncrementalJsonlTail({ initialTailBytes: 4096, maxLines: 200 });

    const result = await tail.readWindow(filePath);

    expect(result.lines.length).toBeLessThanOrEqual(200);
    expect(result.lines[result.lines.length - 1]).toBe(lines[lines.length - 1]);
    expect(result.lines.every((line) => /^row-\d+-x+$/.test(line))).toBe(true);
    expect(result.lines.some((line) => line.startsWith('row-0-'))).toBe(false);
  });

  // info 文件缺失时降级为空窗口，不抛错
  it('文件缺失时降级为空窗口', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'activity-tail-'));
    const tail = new IncrementalJsonlTail();
    const result = await tail.readWindow(path.join(tempDir, 'missing.jsonl'));

    expect(result).toEqual({ lines: [], reset: false, added: 0 });
  });
});
