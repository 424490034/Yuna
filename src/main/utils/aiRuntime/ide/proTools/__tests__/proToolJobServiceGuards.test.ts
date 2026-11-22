/**
 * 专业工具任务服务守卫测试：禁用、不可用、策略拒绝、历史边界与清理。
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProToolJobService } from '../proToolJobServiceCore';
import { createProToolRegistry } from '../proToolRegistryCore';
import type { ProToolAdapterId } from '../proToolAdapterTypes';
import type { ProToolPolicy } from '../proToolPolicyCore';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pro-tool-job-guard-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
});

/** 写入临时脚本并返回路径 */
function writeScript(name: string, source: string): string {
  const script = path.join(root, name);
  writeFileSync(script, source, 'utf8');
  return script;
}

/** 等待指定毫秒 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 创建任务服务测试参数 */
interface GuardFixture {
  /** 目标工具 */
  tool: ProToolAdapterId;
  /** 是否启用 */
  enabled?: boolean;
  /** 可执行文件路径 */
  executablePath?: string;
  /** 调用策略 */
  policy?: ProToolPolicy;
  /** 历史上限 */
  maxHistory?: number;
  /** 并发上限 */
  maxConcurrent?: number;
}

/** 创建带守卫配置的任务服务 */
function createService(options: GuardFixture): ProToolJobService {
  const registry = createProToolRegistry({ env: {} });
  if (options.enabled !== false) {
    registry.enable(options.tool);
  }
  registry.setExecutable(options.tool, options.executablePath ?? process.execPath);
  return new ProToolJobService({
    registry,
    env: {},
    maxConcurrent: options.maxConcurrent,
    maxHistory: options.maxHistory,
    policy: options.policy,
  });
}

describe('proToolJobServiceCore 可用性守卫', () => {
  it('禁用工具在入队前拒绝且不启动进程', async () => {
    const marker = path.join(root, 'disabled.txt');
    const script = writeScript(
      'marker.cjs',
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'spawned');`,
    );
    const service = createService({ tool: 'ida', enabled: false });
    const job = service.submit({ tool: 'ida', args: [script] });
    expect(job.status).toBe('rejected');
    expect(job.failure?.code).toBe('disabled');
    expect(job.failure?.reason).toContain('默认关闭');
    expect(job.result).toBeNull();
    expect(job.finishedAt).not.toBeNull();
    expect(service.queuedCount).toBe(0);
    await delay(100);
    expect(existsSync(marker)).toBe(false);
  });

  it('可执行文件缺失时在入队前拒绝', () => {
    const missing = path.join(root, 'missing-tool');
    const service = createService({ tool: 'markit', executablePath: missing });
    const job = service.submit({ tool: 'markit' });
    expect(job.status).toBe('rejected');
    expect(job.failure?.code).toBe('unavailable');
    expect(job.failure?.reason).toContain('不存在');
  });

  it('策略拒绝与非法请求在入队前拒绝', () => {
    const policy: ProToolPolicy = { enabled: true, allowedTools: ['markit'] };
    const service = createService({ tool: 'ida', policy });
    const denied = service.submit({ tool: 'ida', args: ['--version'] });
    expect(denied.status).toBe('rejected');
    expect(denied.failure?.code).toBe('policy_denied');
    expect(denied.failure?.reason).toContain('不在允许列表');

    const invalid = createService({ tool: 'markit' });
    const rejected = invalid.submit({ tool: 'markit', args: ['value; rm -rf /'] });
    expect(rejected.status).toBe('rejected');
    expect(rejected.failure?.code).toBe('invalid_request');
    expect(rejected.failure?.reason).toContain('参数');
  });
});

describe('proToolJobServiceCore 列表与历史边界', () => {
  it('状态查询、列表过滤与历史裁剪符合上限', async () => {
    const script = writeScript('ok.cjs', "process.stdout.write('ok');");
    const service = createService({ tool: 'markit', maxHistory: 2 });
    const first = service.submit({ tool: 'markit', args: [script] });
    await service.wait(first.id);
    const second = service.submit({ tool: 'markit', args: [script] });
    await service.wait(second.id);
    const third = service.submit({ tool: 'markit', args: [script] });
    await service.wait(third.id);

    expect(await service.status(first.id)).toBeNull();
    expect((await service.status(second.id))?.status).toBe('succeeded');
    const all = service.list();
    expect(all).toHaveLength(2);
    expect(all[0].id).toBe(third.id);
    expect(all[1].id).toBe(second.id);
    expect(service.list({ status: 'succeeded' })).toHaveLength(2);
    expect(service.list({ limit: 1 })[0].id).toBe(third.id);
    expect(service.list({ status: 'failed' })).toHaveLength(0);
    expect(await service.status('missing-job')).toBeNull();
  });
});

describe('proToolJobServiceCore 清理', () => {
  it('关闭服务时取消全部任务并清空内部状态', async () => {
    const marker = path.join(root, 'cleanup-marker.txt');
    const script = writeScript(
      'cleanup.cjs',
      [
        "const fs = require('node:fs');",
        `setTimeout(() => fs.writeFileSync(${JSON.stringify(marker)}, 'late'), 300);`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );
    const service = createService({ tool: 'markit', maxConcurrent: 1 });
    const running = service.submit({ tool: 'markit', args: [script] });
    await delay(80);
    const queued = service.submit({ tool: 'markit', args: [script] });
    const waiting = [service.wait(running.id), service.wait(queued.id)];

    await service.dispose();
    const settled = await Promise.all(waiting);
    expect(settled.every((job) => job?.status === 'cancelled')).toBe(true);
    expect(service.activeCount).toBe(0);
    expect(service.queuedCount).toBe(0);
    expect(service.size).toBe(0);
    expect(service.list()).toHaveLength(0);
    await delay(400);
    expect(existsSync(marker)).toBe(false);
    await service.dispose();
  });
});
