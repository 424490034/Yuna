/**
 * 专业工具任务服务执行测试：提交成功、排队并发、取消、超时与输出封顶。
 */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProToolJobService } from '../proToolJobServiceCore';
import { createProToolRegistry } from '../proToolRegistryCore';
import type { ProToolAdapterId } from '../proToolAdapterTypes';
import type { ProToolPolicy } from '../proToolPolicyCore';

/** 临时目录 */
let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'pro-tool-job-'));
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
interface ServiceFixture {
  /** 启用的工具 */
  tool?: ProToolAdapterId;
  /** 并发上限 */
  maxConcurrent?: number;
  /** 历史上限 */
  maxHistory?: number;
  /** 调用策略 */
  policy?: ProToolPolicy;
}

/** 创建已启用指定工具的任务服务 */
function createService(options?: ServiceFixture): ProToolJobService {
  const tool = options?.tool ?? 'markit';
  const registry = createProToolRegistry({ env: {} });
  registry.enable(tool);
  registry.setExecutable(tool, process.execPath);
  return new ProToolJobService({
    registry,
    env: {},
    maxConcurrent: options?.maxConcurrent,
    maxHistory: options?.maxHistory,
    policy: options?.policy,
  });
}

describe('proToolJobServiceCore 提交执行', () => {
  it('提交后进入队列并返回结构化结果', async () => {
    const script = writeScript(
      'ok.cjs',
      'process.stdout.write(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));',
    );
    const service = createService();
    const job = service.submit({
      tool: 'markit',
      args: [script, '--flag', 'value with space'],
      cwd: root,
    });
    expect(job.status).toBe('queued');
    expect(job.tool).toBe('markit');
    expect(job.submittedAt).toBeGreaterThan(0);
    expect(job.request.args).toEqual([script, '--flag', 'value with space']);
    expect(job.request.cwd).toBe(path.resolve(root));

    const done = await service.wait(job.id);
    expect(done?.status).toBe('succeeded');
    expect(done?.failure).toBeNull();
    expect(done?.startedAt).not.toBeNull();
    expect(done?.finishedAt).not.toBeNull();
    expect(done?.result?.code).toBe('ok');
    expect(done?.result?.ok).toBe(true);
    const payload = JSON.parse(done?.result?.stdout ?? '{}') as { args: string[]; cwd: string };
    expect(payload.args).toEqual(['--flag', 'value with space']);
    expect(payload.cwd).toBe(path.resolve(root));
    expect(service.activeCount).toBe(0);
  });

  it('并发受限时任务排队并按顺序启动', async () => {
    const log = path.join(root, 'concurrency.log');
    const script = writeScript(
      'concurrency.cjs',
      [
        "const fs = require('node:fs');",
        'const [logFile, id, sleep] = process.argv.slice(2);',
        "fs.appendFileSync(logFile, `start ${id}\\n`);",
        "setTimeout(() => fs.appendFileSync(logFile, `end ${id}\\n`), Number(sleep));",
      ].join('\n'),
    );
    const service = createService({ maxConcurrent: 1 });
    const jobs = ['a', 'b', 'c'].map((id) =>
      service.submit({ tool: 'markit', args: [script, log, id, '120'] }),
    );
    expect(service.queuedCount).toBe(3);
    await delay(80);
    expect(service.activeCount).toBe(1);
    expect(service.queuedCount).toBe(2);
    const settled = await Promise.all(jobs.map((job) => service.wait(job.id)));
    expect(settled.every((job) => job?.status === 'succeeded')).toBe(true);

    let running = 0;
    let maxRunning = 0;
    for (const line of readFileSync(log, 'utf8').trim().split('\n')) {
      running += line.startsWith('start') ? 1 : -1;
      maxRunning = Math.max(maxRunning, running);
    }
    expect(maxRunning).toBe(1);
    expect(service.activeCount).toBe(0);
    expect(service.queuedCount).toBe(0);
  });
});

describe('proToolJobServiceCore 取消与超时', () => {
  it('取消排队与运行中的任务并清理进程', async () => {
    const marker = path.join(root, 'late-marker.txt');
    const script = writeScript(
      'long.cjs',
      [
        "const fs = require('node:fs');",
        `setTimeout(() => fs.writeFileSync(${JSON.stringify(marker)}, 'late'), 300);`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );
    const service = createService({ maxConcurrent: 1 });
    const runningJob = service.submit({ tool: 'markit', args: [script] });
    await delay(80);
    expect(service.activeCount).toBe(1);
    const queuedJob = service.submit({ tool: 'markit', args: [script] });

    const cancelledQueued = await service.cancel(queuedJob.id);
    expect(cancelledQueued?.status).toBe('cancelled');
    expect(cancelledQueued?.failure?.code).toBe('cancelled');
    expect(service.queuedCount).toBe(0);

    const cancelledRunning = await service.cancel(runningJob.id);
    expect(cancelledRunning?.status).toBe('cancelled');
    expect(service.activeCount).toBe(0);
    expect(await service.cancel('missing-job')).toBeNull();

    await delay(400);
    expect(existsSync(marker)).toBe(false);
  });

  it('超时后返回超时状态与失败说明', async () => {
    const script = writeScript('timeout.cjs', 'setInterval(() => {}, 1000);');
    const service = createService();
    const started = Date.now();
    const job = service.submit({ tool: 'markit', args: [script], timeoutMs: 100 });
    const done = await service.wait(job.id);
    expect(done?.status).toBe('timed_out');
    expect(done?.failure?.code).toBe('timeout');
    expect(done?.result?.timedOut).toBe(true);
    expect(done?.result?.cancelled).toBe(false);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(service.activeCount).toBe(0);
  });

  it('输出超过上限时封顶并标记结果', async () => {
    const script = writeScript(
      'output.cjs',
      "process.stdout.write(Buffer.alloc(262144, 0x41));process.stderr.write(Buffer.alloc(262144, 0x42));setInterval(() => {}, 1000);",
    );
    const service = createService();
    const job = service.submit({
      tool: 'markit',
      args: [script],
      maxOutputBytes: 128,
      timeoutMs: 5000,
    });
    const done = await service.wait(job.id);
    expect(done?.status).toBe('output_limit');
    expect(done?.failure?.code).toBe('output_limit');
    expect(done?.result?.outputLimitExceeded).toBe(true);
    expect(done?.result?.outputBytes ?? 0).toBeLessThanOrEqual(128);
    const bytes =
      Buffer.byteLength(done?.result?.stdout ?? '', 'utf8') +
      Buffer.byteLength(done?.result?.stderr ?? '', 'utf8');
    expect(bytes).toBeLessThanOrEqual(128);
  });
});
