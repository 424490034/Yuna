/**
 * contentWatch 单测 — 首轮跳过既有文件、稳定后逐文件转换、转换成功后移动原件
 */

import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { startContentWatch, type ContentWatchHandle } from '../contentWatch';
import type { FileeFileResult } from '../types';

/** 生成临时目录 */
async function makeDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(tmpdir(), prefix));
}

/** 轮询等待条件成立（避免依赖固定 sleep 时长） */
async function waitFor(check: () => boolean, timeoutMs = 6_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error('waitFor timeout');
}

describe('startContentWatch', () => {
  let folder = '';
  let outputDir = '';
  let handle: ContentWatchHandle | null = null;

  beforeEach(async () => {
    folder = await makeDir('yuna-watch-');
    outputDir = path.join(folder, 'converted');
  });

  afterEach(async () => {
    handle?.stop();
    handle = null;
    await fs.rm(folder, { recursive: true, force: true });
  });

  it('首轮未开启移原件时忽略既有文件', async () => {
    await fs.writeFile(path.join(folder, 'old.md'), '# 旧文件', 'utf8');
    const convert = jest.fn(async (): Promise<FileeFileResult[]> => []);
    handle = startContentWatch({
      folder,
      target: 'docx',
      outputDir,
      convert,
      onResult: jest.fn(),
      isCancelled: () => false,
      scanIntervalMs: 40,
      settleMs: 40,
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(convert).not.toHaveBeenCalled();
  });

  it('新文件稳定后逐文件转换并回调结果', async () => {
    const convert = jest.fn(async (sources: string[], target: string, outDir: string): Promise<FileeFileResult[]> => {
      expect(target).toBe('docx');
      expect(outDir).toBe(outputDir);
      return [{ source: sources[0], output: path.join(outputDir, 'out.docx') }];
    });
    const results: FileeFileResult[] = [];
    handle = startContentWatch({
      folder,
      target: 'docx',
      outputDir,
      convert: (sources, target, outDir) => convert(sources, target, outDir),
      onResult: (result) => results.push(result),
      isCancelled: () => false,
      scanIntervalMs: 40,
      settleMs: 60,
    });
    // info 首轮扫描已结束，再投放新文件
    await new Promise((resolve) => setTimeout(resolve, 120));
    const source = path.join(folder, 'note.md');
    await fs.writeFile(source, '# 新文件', 'utf8');
    await waitFor(() => results.length > 0);
    expect(convert).toHaveBeenCalledTimes(1);
    expect(convert.mock.calls[0][0]).toEqual([source]);
    expect(results[0].output).toBeTruthy();
  });

  it('开启移原件时转换成功后把源文件移入 originals', async () => {
    const convert = jest.fn(async (sources: string[], _target: string, outDir: string): Promise<FileeFileResult[]> => {
      return [{ source: sources[0], output: path.join(outDir, 'out.docx') }];
    });
    const results: FileeFileResult[] = [];
    handle = startContentWatch({
      folder,
      target: 'docx',
      outputDir,
      moveOriginals: true,
      convert: (sources, target, outDir) => convert(sources, target, outDir),
      onResult: (result) => results.push(result),
      isCancelled: () => false,
      scanIntervalMs: 40,
      settleMs: 40,
    });
    await fs.writeFile(path.join(folder, 'note.md'), '# 新文件', 'utf8');
    await waitFor(() => results.length > 0);
    const originalsDir = path.join(folder, 'originals');
    const moved = await fs.readdir(originalsDir);
    expect(moved).toContain('note.md');
    await expect(fs.readFile(path.join(folder, 'note.md'), 'utf8')).rejects.toBeTruthy();
  });

  it('转换失败时保留原文件并回调错误', async () => {
    const convert = jest.fn(async (sources: string[]): Promise<FileeFileResult[]> => [
      { source: sources[0], error: 'boom' },
    ]);
    const results: FileeFileResult[] = [];
    handle = startContentWatch({
      folder,
      target: 'docx',
      outputDir,
      moveOriginals: true,
      convert: (sources) => convert(sources),
      onResult: (result) => results.push(result),
      isCancelled: () => false,
      scanIntervalMs: 40,
      settleMs: 40,
    });
    await fs.writeFile(path.join(folder, 'bad.md'), '# 失败', 'utf8');
    await waitFor(() => results.length > 0);
    expect(results[0].error).toBe('boom');
    await expect(fs.readFile(path.join(folder, 'bad.md'), 'utf8')).resolves.toBeTruthy();
  });

  it('调用 stop 后不再处理新文件', async () => {
    const convert = jest.fn(async (sources: string[]): Promise<FileeFileResult[]> => [
      { source: sources[0] },
    ]);
    handle = startContentWatch({
      folder,
      target: 'docx',
      outputDir,
      convert: (sources) => convert(sources),
      onResult: jest.fn(),
      isCancelled: () => false,
      scanIntervalMs: 40,
      settleMs: 40,
    });
    handle.stop();
    await fs.writeFile(path.join(folder, 'later.md'), '# 稍后', 'utf8');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(convert).not.toHaveBeenCalled();
  });
});
