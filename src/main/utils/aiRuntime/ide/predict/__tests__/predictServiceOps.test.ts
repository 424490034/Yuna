/**
 * 预测宿主服务操作测试：本地补全/反馈、daemon 路由、策略边界与错误映射。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolvePredictPolicy } from '../predictPolicyCore';
import { createPredictService } from '../predictServiceCore';

/** 训练文本 */
const TRAINING_TEXTS = [
  'can you refactor the parser module',
  'can you refactor the parser module',
  'can you refactor the parser module',
  'I need to refactor the parser tests',
];

/**
 * 构造临时目录。
 * @returns 临时目录路径
 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-service-ops-'));
}

/**
 * 构造启用策略。
 * @param overrides 策略覆盖项
 * @returns 生效策略
 */
function enabledPolicy(overrides: { maxContextChars?: number } = {}) {
  return resolvePredictPolicy({ enabled: true, method: 'ngram', timeoutMs: 2_000, ...overrides });
}

describe('predictServiceCore 本地操作', () => {
  /** 用例临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('同步训练文本后本地补全给出建议', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy() });
    await service.start();
    try {
      /** 同步结果 */
      const sync = await service.sync({ texts: TRAINING_TEXTS });
      expect(sync).toMatchObject({ ok: true, ingested: TRAINING_TEXTS.length, truncated: false });

      /** 补全结果 */
      const completion = await service.complete({ before: 'can you ', prefix: 're' });
      expect(completion.ok).toBe(true);
      if (!completion.ok) return;
      expect(completion.mode).toBe('local');
      expect(completion.suggestion).toMatchObject({ word: 'refactor', suffix: 'factor' });
    } finally {
      await service.stop();
    }
  });

  it('反馈后统计随观察与反馈变化', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy() });
    await service.start();
    try {
      await service.sync({ texts: TRAINING_TEXTS });
      /** 反馈结果 */
      const feedback = await service.feedback({ before: 'can you ', suggestion: 'refactor', accepted: true });
      expect(feedback.ok).toBe(true);
      if (!feedback.ok) return;
      expect(feedback.stats.vocabularySize).toBeGreaterThan(0);
      expect(feedback.stats.totalWords).toBeGreaterThan(0);
    } finally {
      await service.stop();
    }
  });

  it('上下文超限与非法方法按策略拒绝', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy({ maxContextChars: 64 }) });
    await service.start();
    try {
      /** 超限结果 */
      const exceeded = await service.complete({ before: 'a'.repeat(200), prefix: 'b' });
      expect(exceeded).toMatchObject({ ok: false, reason: 'context-exceeded' });

      /** 非法方法结果 */
      const invalid = await service.complete({ before: 'hello ', prefix: 'wo', method: 'bogus' });
      expect(invalid).toMatchObject({ ok: false, reason: 'invalid-method' });
    } finally {
      await service.stop();
    }
  });
});

describe('predictServiceCore daemon 路由操作', () => {
  it('真实 daemon 上补全、反馈与同步均可用', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy(), useDaemon: true });
    /** 启动结果 */
    const started = await service.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    try {
      /** 同步结果 */
      const sync = await service.sync({ texts: TRAINING_TEXTS });
      expect(sync).toMatchObject({ ok: true, ingested: TRAINING_TEXTS.length });

      /** 补全结果 */
      const completion = await service.complete({ before: 'can you ', prefix: 're' });
      expect(completion.ok).toBe(true);
      if (!completion.ok) return;
      expect(completion.mode).toBe('daemon');
      expect(completion.suggestion).toMatchObject({ word: 'refactor' });

      /** 反馈结果 */
      const feedback = await service.feedback({ before: 'can you ', suggestion: 'refactor', accepted: true });
      expect(feedback.ok).toBe(true);
      if (!feedback.ok) return;
      expect(feedback.stats.enabled).toBe(true);
    } finally {
      await service.stop();
    }
  });

  it('daemon 关闭后请求返回 not-running', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy(), useDaemon: true });
    await service.start();
    await service.stop();

    expect(await service.complete({ before: 'can you ', prefix: 're' })).toMatchObject({
      ok: false,
      reason: 'not-running',
    });
  });
});
