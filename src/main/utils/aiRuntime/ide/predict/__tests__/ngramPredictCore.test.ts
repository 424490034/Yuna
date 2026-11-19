/**
 * 本地 N-gram 预测核心测试：真实文本训练、实际补全、反馈、持久化、损坏回退、边界与关闭行为。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { NgramPredictor } from '../ngramPredictCore';

/**
 * 构造启用状态的预测器。
 * @param options 额外选项
 * @returns 预测器实例
 */
function makePredictor(options: Partial<ConstructorParameters<typeof NgramPredictor>[0]> = {}): NgramPredictor {
  return new NgramPredictor({ enabled: true, ...options });
}

/**
 * 重复观察同一文本。
 * @param predictor 预测器
 * @param text 文本
 * @param times 次数
 */
function observeTimes(predictor: NgramPredictor, text: string, times: number): void {
  for (let index = 0; index < times; index += 1) {
    predictor.observe(text);
  }
}

describe('ngramPredictCore 真实文本训练与补全', () => {
  it('从真实短语中学到二元与三元补全', () => {
    const predictor = makePredictor();
    observeTimes(predictor, 'can you refactor the parser module', 4);
    observeTimes(predictor, 'I need to refactor the parser tests', 2);

    expect(predictor.complete('can you ', 're')).toMatchObject({ word: 'refactor', suffix: 'factor' });
    expect(predictor.complete('can you refactor the ', 'pa')).toMatchObject({ word: 'parser', suffix: 'rser' });
    expect(predictor.complete('I need to ', 're')).toMatchObject({ word: 'refactor' });
  });

  it('无上下文时按一元词频补全', () => {
    const predictor = makePredictor();
    observeTimes(predictor, 'refactor refactor refactor release', 1);

    expect(predictor.complete('', 're')).toMatchObject({ word: 'refactor', suffix: 'factor' });
    expect(predictor.complete('', 'zz')).toBeNull();
  });

  it('反馈会强化接受词并削弱拒绝词', () => {
    const predictor = makePredictor();
    observeTimes(predictor, 'please ship the release build', 3);
    const before = predictor.complete('please ship the ', 're');
    expect(before).not.toBeNull();

    predictor.feedback('please ship the ', 'release', false);
    predictor.feedback('please ship the ', 'release', false);
    predictor.feedback('please ship the ', 'release', false);
    const weakened = predictor.complete('please ship the ', 're');
    expect(weakened?.confidence ?? 0).toBeLessThan(before?.confidence ?? 0);

    predictor.feedback('please ship the ', 'release', true);
    const restored = predictor.complete('please ship the ', 're');
    expect(restored?.confidence ?? 0).toBeGreaterThan(weakened?.confidence ?? 0);
  });
});

describe('ngramPredictCore 持久化与损坏回退', () => {
  /** 每个用例独立的临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-ngram-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('原子持久化后可完整回读补全', () => {
    const storePath = path.join(tempDir, 'ngram-state.json');
    const predictor = makePredictor({ storePath });
    observeTimes(predictor, 'deploy the staging cluster now', 3);

    const expected = predictor.complete('deploy the ', 'st');
    expect(expected).not.toBeNull();
    predictor.persist();

    const restored = makePredictor({ storePath });
    expect(restored.loadStatus).toBe('loaded');
    expect(restored.complete('deploy the ', 'st')).toEqual(expected);
    expect(fs.readdirSync(tempDir)).toEqual(['ngram-state.json']);
  });

  it('损坏文件回退为空模型且不抛错', () => {
    const storePath = path.join(tempDir, 'ngram-state.json');
    fs.writeFileSync(storePath, '{not-json', 'utf8');

    const predictor = makePredictor({ storePath });

    expect(predictor.loadStatus).toBe('corrupt');
    expect(predictor.complete('deploy the ', 'st')).toBeNull();
    expect(predictor.getStats().vocabularySize).toBe(0);
  });

  it('缺失文件以空模型启动', () => {
    const storePath = path.join(tempDir, 'ngram-state.json');
    const predictor = makePredictor({ storePath });

    expect(predictor.loadStatus).toBe('missing');
    expect(predictor.complete('', 'ab')).toBeNull();
  });
});

describe('ngramPredictCore 边界与关闭行为', () => {
  it('词表、上下文与历史均受上限约束', () => {
    const predictor = makePredictor({ maxVocabulary: 3, maxContexts: 2, maxHistoryWords: 4 });
    predictor.observe('alpha beta gamma delta epsilon zeta eta theta');

    const stats = predictor.getStats();

    expect(stats.vocabularySize).toBeLessThanOrEqual(3);
    expect(stats.bigramCount).toBeLessThanOrEqual(2);
    expect(stats.trigramCount).toBeLessThanOrEqual(2);
    expect(stats.historySize).toBeLessThanOrEqual(4);
  });

  it('默认关闭时观察与补全均为空操作', () => {
    const predictor = new NgramPredictor();
    predictor.observe('hello world hello world');

    expect(predictor.complete('hello ', 'wo')).toBeNull();
    expect(predictor.getStats().vocabularySize).toBe(0);
  });

  it('空文本与空前缀返回空补全', () => {
    const predictor = makePredictor();
    predictor.observe('');

    expect(predictor.complete('', '')).toBeNull();
    expect(predictor.getStats().historySize).toBe(0);
  });
});
