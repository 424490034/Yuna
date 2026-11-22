/**
 * 预测宿主服务生命周期测试：默认关闭、显式启停、daemon 模式、配置门禁与损坏快照回退。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { connectPredictDaemonClient } from '../predictDaemonClientCore';
import { resolvePredictPolicy } from '../predictPolicyCore';
import { createPredictService } from '../predictServiceCore';

/**
 * 构造临时目录。
 * @returns 临时目录路径
 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-service-lifecycle-'));
}

/**
 * 构造启用策略。
 * @returns 生效策略
 */
function enabledPolicy() {
  return resolvePredictPolicy({ enabled: true, method: 'ngram', timeoutMs: 2_000 });
}

describe('predictServiceCore 默认关闭与显式启动', () => {
  it('创建后不运行，未启用时 start 明确失败', async () => {
    /** 宿主服务 */
    const service = createPredictService();

    expect(service.status()).toMatchObject({ running: false, mode: 'stopped', enabled: false });
    /** 启动结果 */
    const started = await service.start();

    expect(started.ok).toBe(false);
    if (started.ok) return;
    expect(started.reason).toBe('disabled');
    expect(service.status().running).toBe(false);
    expect(service.status().endpoint).toBeNull();
  });

  it('未启动时补全、反馈与同步均返回 not-running', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy() });

    /** 补全结果 */
    const completion = await service.complete({ before: 'hello ', prefix: 'wo' });
    /** 反馈结果 */
    const feedback = await service.feedback({ before: 'hello ', suggestion: 'world', accepted: true });
    /** 同步结果 */
    const sync = await service.sync({ texts: ['hello world'] });

    expect(completion).toMatchObject({ ok: false, reason: 'not-running' });
    expect(feedback).toMatchObject({ ok: false, reason: 'not-running' });
    expect(sync).toMatchObject({ ok: false, reason: 'not-running' });
  });
});

describe('predictServiceCore 本地模式启停', () => {
  /** 用例临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('start/status/stop 反映运行状态并可重复启停', async () => {
    /** 宿主服务 */
    const service = createPredictService({
      policy: enabledPolicy(),
      predictor: { storePath: path.join(tempDir, 'ngram.json') },
    });

    /** 启动结果 */
    const started = await service.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.status).toMatchObject({ running: true, mode: 'local', enabled: true, endpoint: null });
    expect(started.status.stats.enabled).toBe(true);

    /** 重复启动保持运行 */
    const again = await service.start();
    expect(again.ok).toBe(true);

    /** 停止结果 */
    const stopped = await service.stop();
    expect(stopped.ok).toBe(true);
    if (!stopped.ok) return;
    expect(stopped.status).toMatchObject({ running: false, mode: 'stopped' });
    expect(fs.existsSync(path.join(tempDir, 'ngram.json'))).toBe(true);

    /** 停止后再启 */
    expect((await service.stop()).ok).toBe(true);
    expect((await service.start()).ok).toBe(true);
    await service.stop();
  });
});

describe('predictServiceCore daemon 模式启停', () => {
  it('通过真实本地 daemon 路由并暴露端点与进程信息', async () => {
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy(), useDaemon: true });

    /** 启动结果 */
    const started = await service.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.status.mode).toBe('daemon');
    expect(started.status.endpoint).toMatch(/yuna-predict/);
    expect(started.status.pid).toBe(process.pid);

    /** 端点值 */
    const endpoint = started.status.endpoint ?? '';
    /** 停止结果 */
    const stopped = await service.stop();
    expect(stopped.ok).toBe(true);
    if (!stopped.ok) return;
    expect(stopped.status.mode).toBe('stopped');
    expect(stopped.status.endpoint).toBeNull();

    await expect(connectPredictDaemonClient({ endpoint, connectTimeoutMs: 500 })).rejects.toThrow();
  });
});

describe('predictServiceCore 配置与损坏回退', () => {
  /** 用例临时目录 */
  let tempDir = '';

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('运行中拒绝配置，停止后配置生效', async () => {
    /** 宿主服务 */
    const service = createPredictService();

    /** 停止时配置 */
    const configured = service.configure({ enabled: true, maxTokens: 32 });
    expect(configured.ok).toBe(true);
    if (!configured.ok) return;
    expect(configured.policy.enabled).toBe(true);
    expect(configured.policy.maxTokens).toBe(32);

    await service.start();
    /** 运行中配置 */
    const blocked = service.configure({ timeoutMs: 1_000 });
    expect(blocked).toMatchObject({ ok: false, reason: 'invalid-state' });
    await service.stop();

    /** 停止后再配置 */
    const reopened = service.configure({ enabled: false });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;
    expect(reopened.policy.enabled).toBe(false);
    expect((await service.start()).ok).toBe(false);
  });

  it('损坏快照回退为空模型并仍可启动', async () => {
    /** 快照路径 */
    const storePath = path.join(tempDir, 'ngram.json');
    fs.writeFileSync(storePath, '{not-valid-json', 'utf8');
    /** 宿主服务 */
    const service = createPredictService({ policy: enabledPolicy(), predictor: { storePath } });

    /** 启动结果 */
    const started = await service.start();
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.status.stats.loadStatus).toBe('corrupt');
    expect(started.status.stats.vocabularySize).toBe(0);

    /** 同步结果 */
    const sync = await service.sync({ texts: ['recover from corrupt state'] });
    expect(sync.ok).toBe(true);
    await service.stop();
    expect(fs.existsSync(storePath)).toBe(true);
  });
});
