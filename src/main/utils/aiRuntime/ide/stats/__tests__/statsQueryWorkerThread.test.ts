/**
 * @jest-environment node
 */
// info 统计查询真实 worker 线程验收：不阻塞主线程、可停止、结果回传

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  disposeCostDashboardQueries,
  overrideCostDashboardExecutorForTest,
  overrideStatsQueryWorkerEntryForTest,
  queryCostDashboard,
  stopCostDashboardQuery,
} from '../statsQueryWorkerClient';
import type { CostDashboardInput } from '../costDashboardTypes';

/** 临时 worker 脚本目录 */
let fixtureDir = '';

/** 构造查询输入 */
function makeInput(): CostDashboardInput {
  return {
    events: [],
    fromMs: 0,
    toMs: 1,
    pricing: [],
    ctx: {
      mode: 'off',
      globalMultiplier: 1,
      globalHours: [],
      holidays: [],
      workdays: [],
      currency: 'USD',
      usdToCny: 7,
    },
  };
}

/** worker 回传的最小结果构造脚本片段 */
const RESULT_SNIPPET = `
const input = workerData.input;
const result = {
  currency: input.ctx.currency,
  fromMs: input.fromMs,
  toMs: input.toMs,
  totals: {
    currency: input.ctx.currency,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    turnCount: 0,
  },
  daily: [],
  weekly: [],
  monthly: [],
  byModel: [],
  byProvider: [],
  byPurpose: [],
  byKind: [],
  pricing: [],
  details: [],
  duplicatesSkipped: 0,
};
`;

/** 写入 worker 脚本并返回路径 */
function writeFixture(name: string, body: string): string {
  const file = path.join(fixtureDir, name);
  writeFileSync(file, body, 'utf8');
  return file;
}

/** 假线程入口（立即回传结果） */
function writeReplyWorker(): string {
  return writeFixture(
    'reply-worker.cjs',
    `const { parentPort, workerData } = require('node:worker_threads');\n${RESULT_SNIPPET}\nparentPort.postMessage({ ok: true, result });\n`,
  );
}

/** 假线程入口（延迟回传结果） */
function writeSlowWorker(delayMs: number): string {
  return writeFixture(
    'slow-worker.cjs',
    `const { parentPort, workerData } = require('node:worker_threads');\n${RESULT_SNIPPET}\nsetTimeout(() => parentPort.postMessage({ ok: true, result }), ${delayMs});\n`,
  );
}

/** 假线程入口（永不回传，等待被终止） */
function writeHangingWorker(): string {
  return writeFixture(
    'hanging-worker.cjs',
    `const { parentPort } = require('node:worker_threads');\nparentPort.on('message', () => undefined);\nsetInterval(() => undefined, 1000);\n`,
  );
}

describe('statsQueryWorkerClient 真实 worker 线程', () => {
  beforeAll(() => {
    fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'stats-worker-'));
  });

  beforeEach(() => {
    overrideCostDashboardExecutorForTest(null);
    overrideStatsQueryWorkerEntryForTest(null);
  });

  afterEach(() => {
    overrideStatsQueryWorkerEntryForTest(null);
    overrideCostDashboardExecutorForTest(null);
    disposeCostDashboardQueries();
  });

  afterAll(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('线程内构建并回传结果', async () => {
    overrideStatsQueryWorkerEntryForTest(writeReplyWorker());
    const outcome = await queryCostDashboard(makeInput(), { key: 'worker-reply', scope: 'worker' });
    expect(outcome.status).toBe('fresh');
    expect(outcome.result?.currency).toBe('USD');
  });

  it('慢查询不阻塞主线程事件循环', async () => {
    overrideStatsQueryWorkerEntryForTest(writeSlowWorker(250));
    const order: string[] = [];
    const pending = queryCostDashboard(makeInput(), { key: 'worker-slow', scope: 'worker' }).then(
      (outcome) => {
        order.push(outcome.status);
        return outcome;
      },
    );
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        order.push('tick');
        resolve();
      }, 50);
    });
    expect(order).toEqual(['tick']);
    const outcome = await pending;
    expect(outcome.status).toBe('fresh');
    expect(order).toEqual(['tick', 'fresh']);
  });

  it('停止作用域立即结算并终止挂起线程', async () => {
    overrideStatsQueryWorkerEntryForTest(writeHangingWorker());
    const pending = queryCostDashboard(makeInput(), { key: 'worker-hang', scope: 'worker-stop' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const startedAt = Date.now();
    stopCostDashboardQuery('worker-stop');
    const outcome = await pending;
    expect(outcome).toMatchObject({ status: 'stopped', result: null });
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });
});
