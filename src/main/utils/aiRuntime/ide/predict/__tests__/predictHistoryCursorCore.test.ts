/**
 * 预测历史游标核心测试：缺失、原子持久化、损坏回退、截断/轮转与增量起点。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createEmptyHistoryCursor,
  findHistoryCursorEntry,
  loadPredictHistoryCursor,
  resolveHistoryStart,
  savePredictHistoryCursor,
  upsertHistoryCursorEntry,
  type PredictHistoryCursorEntry,
} from '../predictHistoryCursorCore';

/**
 * 构造临时目录。
 * @returns 临时目录路径
 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-history-cursor-'));
}

/**
 * 构造游标条目。
 * @param overrides 覆盖字段
 * @returns 游标条目
 */
function makeEntry(overrides: Partial<PredictHistoryCursorEntry> = {}): PredictHistoryCursorEntry {
  return { path: '/tmp/history.jsonl', offset: 10, mtimeMs: 200, size: 20, ingested: 2, ...overrides };
}

describe('predictHistoryCursorCore 读取与写入', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('缺失文件返回缺失状态与空游标', () => {
    /** 游标路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');

    expect(loadPredictHistoryCursor(cursorPath)).toEqual({
      status: 'missing',
      state: createEmptyHistoryCursor(),
    });
  });

  it('原子写入后可完整回读', () => {
    /** 游标路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    /** 待写入状态 */
    const state = upsertHistoryCursorEntry(createEmptyHistoryCursor(), makeEntry());

    savePredictHistoryCursor(cursorPath, state);

    expect(loadPredictHistoryCursor(cursorPath).status).toBe('loaded');
    expect(loadPredictHistoryCursor(cursorPath).state.entries).toEqual([makeEntry()]);
    expect(fs.readdirSync(tempDir)).toEqual(['cursor.json']);
  });

  it('损坏 JSON 回退为空游标', () => {
    /** 游标路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(cursorPath, '{not-json', 'utf8');

    expect(loadPredictHistoryCursor(cursorPath)).toEqual({
      status: 'corrupt',
      state: createEmptyHistoryCursor(),
    });
  });

  it('版本不支持与非法条目均回退为空游标', () => {
    /** 游标路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(cursorPath, JSON.stringify({ version: 99, entries: [] }), 'utf8');
    expect(loadPredictHistoryCursor(cursorPath).status).toBe('unsupported');

    fs.writeFileSync(
      cursorPath,
      JSON.stringify({ version: 1, entries: [{ path: '', offset: -1, mtimeMs: 0, size: 0, ingested: 0 }] }),
      'utf8',
    );
    expect(loadPredictHistoryCursor(cursorPath).status).toBe('corrupt');
  });
});

describe('predictHistoryCursorCore 增量起点', () => {
  it('首次读取从头开始，正常追加沿用偏移', () => {
    expect(resolveHistoryStart(undefined, { size: 30, mtimeMs: 100 })).toEqual({ offset: 0, reset: false });
    expect(resolveHistoryStart(makeEntry(), { size: 30, mtimeMs: 210 })).toEqual({ offset: 10, reset: false });
    expect(resolveHistoryStart(makeEntry(), { size: 20, mtimeMs: 200 })).toEqual({ offset: 10, reset: false });
  });

  it('截断、回退时间与偏移越过文件大小时重置', () => {
    expect(resolveHistoryStart(makeEntry(), { size: 15, mtimeMs: 210 })).toEqual({ offset: 0, reset: true });
    expect(resolveHistoryStart(makeEntry(), { size: 30, mtimeMs: 100 })).toEqual({ offset: 0, reset: true });
    expect(resolveHistoryStart(makeEntry({ offset: 40 }), { size: 30, mtimeMs: 210 })).toEqual({
      offset: 0,
      reset: true,
    });
  });

  it('upsert 按路径替换并保留其它条目', () => {
    /** 初始状态 */
    const initial = upsertHistoryCursorEntry(createEmptyHistoryCursor(), makeEntry());
    /** 更新状态 */
    const updated = upsertHistoryCursorEntry(initial, makeEntry({ offset: 15, ingested: 3 }));
    /** 新增状态 */
    const appended = upsertHistoryCursorEntry(updated, makeEntry({ path: '/tmp/other.jsonl' }));

    expect(appended.entries).toHaveLength(2);
    expect(findHistoryCursorEntry(appended, '/tmp/history.jsonl')).toMatchObject({ offset: 15, ingested: 3 });
    expect(findHistoryCursorEntry(appended, '/tmp/missing.jsonl')).toBeUndefined();
  });
});
