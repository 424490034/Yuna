/**
 * 预测历史安全测试：缺失文件、损坏游标与配置根目录越界。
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
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-history-safety-'));
}

describe('predictHistoryCore 异常与安全', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('缺失文件安全跳过', () => {
    /** 预测器 */
    const predictor = new NgramPredictor({ enabled: true });
    /** 缺失路径 */
    const missing = path.join(tempDir, 'missing.jsonl');

    /** 摄取结果 */
    const result = ingestPredictHistory({
      predictor,
      roots: [tempDir],
      sources: [{ path: missing }],
      cursorPath: path.join(tempDir, 'cursor.json'),
    });

    expect(result.ingested).toBe(0);
    expect(result.sources[0].status).toBe('missing');
    expect(predictor.getStats().totalWords).toBe(0);
  });

  it('损坏游标回退后从头摄取', () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    fs.writeFileSync(historyPath, '{"text":"recover from corrupt cursor"}\n', 'utf8');
    fs.writeFileSync(cursorPath, '{broken', 'utf8');
    /** 预测器 */
    const predictor = new NgramPredictor({ enabled: true });

    /** 摄取结果 */
    const result = ingestPredictHistory({ predictor, roots: [tempDir], sources: [{ path: historyPath }], cursorPath });

    expect(result.ingested).toBe(1);
    expect(loadPredictHistoryCursor(cursorPath).status).toBe('loaded');
  });

  it('配置根目录之外的文件被拒绝', () => {
    /** 根目录 */
    const root = path.join(tempDir, 'root');
    fs.mkdirSync(root);
    /** 越界目录 */
    const outside = path.join(tempDir, 'outside');
    fs.mkdirSync(outside);
    /** 越界文件路径 */
    const outsidePath = path.join(outside, 'history.jsonl');
    fs.writeFileSync(outsidePath, '{"text":"escaped prompt"}\n', 'utf8');
    /** 预测器 */
    const predictor = new NgramPredictor({ enabled: true });

    /** 摄取结果 */
    const result = ingestPredictHistory({ predictor, roots: [root], sources: [{ path: outsidePath }] });

    expect(result.ingested).toBe(0);
    expect(result.sources[0].status).toBe('blocked');
    expect(predictor.getStats().totalWords).toBe(0);
  });
});
