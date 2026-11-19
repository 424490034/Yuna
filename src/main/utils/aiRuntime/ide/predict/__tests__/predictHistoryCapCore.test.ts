/**
 * 预测历史容量上限测试：按行数与字节数限制单次读取，跨运行继续推进游标。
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
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-history-cap-'));
}

/**
 * 构造启用状态的预测器。
 * @returns 预测器实例
 */
function makePredictor(): NgramPredictor {
  return new NgramPredictor({ enabled: true });
}

describe('predictHistoryCore 容量上限', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('maxLines 限制单次摄取并在后续运行完成剩余行', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(
      historyPath,
      ['{"text":"one alpha"}', '{"text":"two beta"}', '{"text":"three gamma"}', '{"text":"four delta"}', '{"text":"five epsilon"}'].join(
        '\n',
      ) + '\n',
      'utf8',
    );
    /** 预测器 */
    const predictor = makePredictor();
    /** 摄取选项 */
    const options = { predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath, maxLines: 2 };

    expect(ingestPredictHistory(options).ingested).toBe(2);
    expect(ingestPredictHistory(options).ingested).toBe(2);
    expect(ingestPredictHistory(options).ingested).toBe(1);
    expect(ingestPredictHistory(options).ingested).toBe(0);
    expect(loadPredictHistoryCursor(cursorPath).state.entries[0]?.offset).toBe(fs.statSync(historyPath).size);
  });

  it('maxFileBytes 限制单次读取字节并在后续运行完成剩余行', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    /** 第一行 */
    const firstLine = '{"text":"alpha beta gamma"}\n';
    fs.writeFileSync(
      historyPath,
      `${firstLine}{"text":"delta epsilon zeta"}\n{"text":"eta theta iota"}\n`,
      'utf8',
    );
    /** 预测器 */
    const predictor = makePredictor();
    /** 摄取选项 */
    const options = {
      predictor,
      roots: [tempDir],
      sources: [{ path: historyPath }],
      cursorPath,
      maxFileBytes: Buffer.byteLength(firstLine) + 5,
    };

    expect(ingestPredictHistory(options).ingested).toBe(1);
    expect(ingestPredictHistory(options).ingested).toBe(1);
    expect(ingestPredictHistory(options).ingested).toBe(1);
    expect(ingestPredictHistory(options).ingested).toBe(0);
    expect(predictor.getStats().totalWords).toBe(9);
  });
});
