/**
 * webExtractWorkerClient 验收：1MB 页面、worker 失败回退、取消与输出预算
 * @jest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  extractHtmlOffMain,
  overrideWebExtractWorkerEntryForTest,
} from '../webExtractWorkerClient';
import { runWebExtractTask, type WebExtractTaskRequest } from '../webExtractTask';

/** 临时脚本目录 */
let fixtureDir = '';

/** 写入 worker 脚本并返回路径 */
function writeFixture(name: string, body: string): string {
  const file = path.join(fixtureDir, name);
  writeFileSync(file, body, 'utf8');
  return file;
}

/** 构造约 1MB 的正文页面 */
function buildLargeHtml(marker: string, targetChars = 1_000_000): string {
  const repeated = 'content '.repeat(Math.ceil(targetChars / 8));
  return `<html><head><title>Large</title></head><body><article><h1>${marker}</h1><p>${repeated}</p></article></body></html>`;
}

/** 构造提取任务入参 */
function makeRequest(
  overrides: Partial<WebExtractTaskRequest> = {},
): WebExtractTaskRequest {
  return {
    url: 'https://example.test/doc',
    html: '<html><body><article><p>FALLBACK CONTENT</p></article></body></html>',
    extractMode: 'text',
    readabilityEnabled: true,
    siteReadersEnabled: true,
    maxChars: 5_000,
    selector: { kind: 'none' },
    ...overrides,
  };
}

describe('webExtractWorkerClient', () => {
  beforeAll(() => {
    fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'web-extract-worker-'));
  });

  beforeEach(() => {
    overrideWebExtractWorkerEntryForTest(null);
  });

  afterEach(() => {
    overrideWebExtractWorkerEntryForTest(null);
  });

  afterAll(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('1MB 页面走 worker 并回传有界结果', async () => {
    overrideWebExtractWorkerEntryForTest(
      writeFixture(
        'large-worker.cjs',
        "const { parentPort, workerData } = require('node:worker_threads');\nconst size = workerData.request.html.length;\nparentPort.postMessage({ ok: true, result: { ok: true, method: 'readability', text: `WORKER:${size}`, title: 'WT', attempts: [{ method: 'readability', ok: true, reason: 'ok', chars: 10 }], selectedLines: 0 } });\n",
      ),
    );
    const outcome = await extractHtmlOffMain(
      makeRequest({ html: buildLargeHtml('ALPHA') }),
    );
    expect(outcome.usedWorker).toBe(true);
    expect(outcome.result.text).toMatch(/^WORKER:1\d{6}$/);
  });

  it('worker 抛错时回退同进程提取', async () => {
    overrideWebExtractWorkerEntryForTest(
      writeFixture('boom-worker.cjs', "throw new Error('boom');\n"),
    );
    const outcome = await extractHtmlOffMain(
      makeRequest({
        html: '<html><body><article><p>BETA</p></article></body></html>',
      }),
      { thresholdChars: 1 },
    );
    expect(outcome.usedWorker).toBe(false);
    expect(outcome.result.ok).toBe(true);
    expect(outcome.result.text).toContain('BETA');
  });

  it('外部取消立即终止线程并抛出取消错误', async () => {
    overrideWebExtractWorkerEntryForTest(
      writeFixture(
        'hanging-worker.cjs',
        "const { parentPort } = require('node:worker_threads');\nparentPort.on('message', () => undefined);\nsetInterval(() => undefined, 1000);\n",
      ),
    );
    const controller = new AbortController();
    const startedAt = Date.now();
    const pending = extractHtmlOffMain(
      makeRequest({
        html: '<html><body><article><p>GAMMA</p></article></body></html>',
      }),
      { signal: controller.signal, thresholdChars: 1 },
    );
    setTimeout(() => controller.abort(), 30);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it('1MB 页面提取结果受输出预算约束', async () => {
    const result = await runWebExtractTask(
      makeRequest({ html: buildLargeHtml('DELTA'), maxChars: 2_000 }),
    );
    expect(result.ok).toBe(true);
    expect(result.text).toContain('DELTA');
    expect(result.text.length).toBeLessThanOrEqual(2_000);
  }, 20_000);
});
