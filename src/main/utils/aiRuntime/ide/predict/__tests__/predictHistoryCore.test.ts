/**
 * 预测历史摄取核心测试：初始摄取、增量游标、畸形行、截断、缺失、损坏游标、越界与去重。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NgramPredictor } from '../ngramPredictCore';
import { loadPredictHistoryCursor } from '../predictHistoryCursorCore';
import { ingestPredictHistory } from '../predictHistoryCore';

/**
 * 构造临时目录。
 * @returns 临时目录路径
 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-history-'));
}

/**
 * 构造启用状态的预测器。
 * @returns 预测器实例
 */
function makePredictor(): NgramPredictor {
  return new NgramPredictor({ enabled: true });
}

describe('predictHistoryCore 初始摄取', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('解析多种记录形状、忽略畸形行并写入游标', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    /** 历史内容 */
    const content = [
      '{"display":"Please refactor the parser module"}',
      '{"text":"Please   refactor the parser module"}',
      '{"prompt":"/clear"}',
      '{"display":',
      '{"prompt":"Write incremental cursor tests"}',
      '{"text":42}',
      '',
    ].join('\n');
    fs.writeFileSync(historyPath, `${content}\n`, 'utf8');
    /** 预测器 */
    const predictor = makePredictor();

    /** 摄取结果 */
    const result = ingestPredictHistory({
      predictor,
      roots: [tempDir],
      sources: [{ path: historyPath }],
      cursorPath,
    });

    expect(result.ingested).toBe(2);
    expect(result.skipped).toBe(5);
    expect(result.sources[0]).toMatchObject({ status: 'ingested', ingested: 2 });
    expect(predictor.getStats().totalWords).toBe(9);
    /** 游标状态 */
    const cursor = loadPredictHistoryCursor(cursorPath);
    expect(cursor.status).toBe('loaded');
    expect(cursor.state.entries).toHaveLength(1);
    expect(cursor.state.entries[0]).toMatchObject({
      path: historyPath,
      offset: fs.statSync(historyPath).size,
      ingested: 2,
    });
  });

  it('同一批次内归一化去重', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'dedupe.jsonl');
    fs.writeFileSync(
      historyPath,
      [
        '{"text":"Fix the bug"}',
        '{"text":"Fix   the bug"}',
        '{"display":" Fix the bug "}',
        '{"prompt":"Fix the bug"}',
      ].join('\n') + '\n',
      'utf8',
    );
    /** 预测器 */
    const predictor = makePredictor();

    /** 摄取结果 */
    const result = ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }] });

    expect(result.ingested).toBe(1);
    expect(result.skipped).toBe(3);
    expect(predictor.getStats().totalWords).toBe(3);
  });
});

describe('predictHistoryCore 增量与截断', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('后续运行只读取新增数据', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(historyPath, '{"text":"alpha beta gamma"}\n', 'utf8');
    /** 预测器 */
    const predictor = makePredictor();

    expect(
      ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath }).ingested,
    ).toBe(1);
    fs.appendFileSync(historyPath, '{"text":"delta epsilon zeta"}\n', 'utf8');
    expect(
      ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath }).ingested,
    ).toBe(1);
    expect(
      ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath }).ingested,
    ).toBe(0);
    expect(predictor.getStats().totalWords).toBe(6);
  });

  it('文件截断后从头重新摄取', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(
      historyPath,
      ['{"text":"first prompt about parsers"}', '{"text":"second prompt about tests"}', '{"text":"third prompt about builds"}'].join(
        '\n',
      ) + '\n',
      'utf8',
    );
    /** 预测器 */
    const predictor = makePredictor();
    expect(
      ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath }).ingested,
    ).toBe(3);

    fs.writeFileSync(historyPath, '{"text":"only one prompt remains"}\n', 'utf8');
    /** 截断后结果 */
    const result = ingestPredictHistory({
      predictor,
      roots: [tempDir],
      sources: [{ path: historyPath }],
      cursorPath,
    });

    expect(result.ingested).toBe(1);
    expect(loadPredictHistoryCursor(cursorPath).state.entries[0]).toMatchObject({ offset: fs.statSync(historyPath).size, ingested: 1 });
  });

  it('未闭合尾行不消费，追加完成后才摄取', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(historyPath, '{"text":"first prompt here"}\n{"text":"second prompt pending', 'utf8');
    /** 预测器 */
    const predictor = makePredictor();

    expect(
      ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath }).ingested,
    ).toBe(1);
    expect(loadPredictHistoryCursor(cursorPath).state.entries[0]?.offset).toBe(
      Buffer.byteLength('{"text":"first prompt here"}\n'),
    );

    fs.appendFileSync(historyPath, ' and done"}\n', 'utf8');
    expect(
      ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath }).ingested,
    ).toBe(1);
    expect(predictor.getStats().totalWords).toBe(8);
  });
});
