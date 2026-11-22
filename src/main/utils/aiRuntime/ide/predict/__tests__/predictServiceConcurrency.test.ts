/**
 * 预测宿主服务并发与清理测试：daemon 并发请求、停止后资源回收与状态复位。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { connectPredictDaemonClient } from '../predictDaemonClientCore';
import { resolvePredictPolicy } from '../predictPolicyCore';
import { createPredictService } from '../predictServiceCore';

/** 训练文本 */
const TRAINING_TEXTS = [
  'concurrent requests share one predictor',
  'concurrent requests share one predictor',
  'concurrent requests share one predictor',
];

/**
 * 构造临时目录。
 * @returns 临时目录路径
 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-service-concurrent-'));
}

/**
 * 构造启用策略。
 * @returns 生效策略
 */
function enabledPolicy() {
  return resolvePredictPolicy({ enabled: true, method: 'ngram', timeoutMs: 2_000 });
}

describe('predictServiceCore 并发请求', () => {
  it('daemon 模式下并发补全与反馈全部成功', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy(), useDaemon: true });
    /** 启动结果 */
    const started = await service.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    try {
      await service.sync({ texts: TRAINING_TEXTS });
      /** 并发任务 */
      const tasks = Array.from({ length: 20 }, (_, index) =>
        index % 2 === 0
          ? service.complete({ before: 'concurrent ', prefix: 're' })
          : service.feedback({ before: 'concurrent ', suggestion: 'requests', accepted: index % 4 === 1 }),
      );
      /** 并发结果 */
      const results = await Promise.all(tasks);

      expect(results).toHaveLength(20);
      for (const result of results) {
        expect(result.ok).toBe(true);
      }
      expect(service.status().stats.totalWords).toBeGreaterThan(0);
    } finally {
      await service.stop();
    }
  });
});

describe('predictServiceCore 停止清理', () => {
  /** 用例临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('停止后关闭客户端、回收端点并保留快照与游标', async () => {
    /** 历史文件路径 */
    const historyPath = path.join(tempDir, 'history.jsonl');
    /** 游标文件路径 */
    const cursorPath = path.join(tempDir, 'cursor.json');
    /** 快照文件路径 */
    const storePath = path.join(tempDir, 'ngram.json');
    fs.writeFileSync(historyPath, '{"text":"cleanup after daemon stop"}\n', 'utf8');
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      useDaemon: true,
      predictor: { storePath },
      history: { roots: [tempDir], sources: [{ path: historyPath }], cursorPath },
    });
    /** 启动结果 */
    const started = await service.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    /** 端点 */
    const endpoint = started.status.endpoint ?? '';
    await service.sync();

    /** 停止结果 */
    const stopped = await service.stop();
    expect(stopped.ok).toBe(true);
    expect(fs.existsSync(storePath)).toBe(true);
    expect(fs.existsSync(cursorPath)).toBe(true);
    expect(service.status()).toMatchObject({ running: false, mode: 'stopped', connections: 0 });
    await expect(connectPredictDaemonClient({ endpoint, connectTimeoutMs: 500 })).rejects.toThrow();
  });

  it('停止不会阻止后续重新启动', async () => {
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      useDaemon: true,
      predictor: { storePath: path.join(tempDir, 'ngram.json') },
    });
    await service.start();
    await service.stop();
    /** 再次启动 */
    const restarted = await service.start();

    expect(restarted.ok).toBe(true);
    if (!restarted.ok) return;
    expect(restarted.status.mode).toBe('daemon');
    expect((await service.sync({ texts: ['restart works'] })).ok).toBe(true);
    await service.stop();
  });
});
