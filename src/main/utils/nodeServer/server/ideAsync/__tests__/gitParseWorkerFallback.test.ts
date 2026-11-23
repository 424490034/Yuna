/**
 * @jest-environment node
 */
// info Git 状态解析 worker 客户端验收：小输出同进程、大输出走线程、线程失败回退同进程

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  overrideGitParseWorkerEntryForTest,
  parseGitStatusOffMain,
} from '../gitParseWorkerClient';

/** 临时脚本目录 */
let fixtureDir = '';

/** 写入脚本并返回路径 */
function writeFixture(name: string, body: string): string {
  const file = path.join(fixtureDir, name);
  writeFileSync(file, body, 'utf8');
  return file;
}

/** 超过线程阈值的 status 文本（触发 worker 分支） */
function bigStatusStdout(): string {
  const padding = '?? pad'.concat('\0'.repeat(1)).padEnd(200_000, '\0');
  return ['## main...origin/main [ahead 1]', 'M  a.txt', padding].join('\0');
}

/** 小型 status 文本 */
const SMALL_STDOUT = ['## main...origin/main [behind 2]', ' M work.txt', '?? new.txt'].join('\0');

describe('parseGitStatusOffMain', () => {
  beforeAll(() => {
    fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'git-parse-worker-'));
  });

  beforeEach(() => {
    overrideGitParseWorkerEntryForTest(null);
  });

  afterEach(() => {
    overrideGitParseWorkerEntryForTest(null);
  });

  afterAll(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('小输出直接同进程解析，保留分支头与分区语义', async () => {
    const result = await parseGitStatusOffMain({ stdout: SMALL_STDOUT, root: '/ws', topLevel: '/ws' });
    expect(result.branch).toBe('main');
    expect(result.hasUpstream).toBe(true);
    expect(result.behind).toBe(2);
    expect(result.untrackedRels).toEqual(['new.txt']);
    expect(result.unstagedRels).toEqual(['work.txt']);
  });

  it('大输出走线程解析并回传结果', async () => {
    overrideGitParseWorkerEntryForTest(
      writeFixture(
        'reply-worker.cjs',
        "const { parentPort } = require('node:worker_threads');\nparentPort.postMessage({ ok: true, result: { branch: 'from-worker', hasUpstream: true, ahead: 9, behind: 0, entries: [], stagedRels: [], unstagedRels: [], untrackedRels: [], conflictRels: [], changedPaths: [], pathStatus: {}, lines: [] } });\n",
      ),
    );
    const result = await parseGitStatusOffMain({
      stdout: bigStatusStdout(),
      root: '/ws',
      topLevel: '/ws',
    });
    expect(result.branch).toBe('from-worker');
    expect(result.ahead).toBe(9);
  });

  it('线程抛错时回退同进程解析', async () => {
    overrideGitParseWorkerEntryForTest(
      writeFixture('boom-worker.cjs', "throw new Error('boom');\n"),
    );
    const result = await parseGitStatusOffMain({
      stdout: bigStatusStdout(),
      root: '/ws',
      topLevel: '/ws',
    });
    expect(result.branch).toBe('main');
    expect(result.ahead).toBe(1);
  });

  it('入口产物缺失时回退同进程解析', async () => {
    overrideGitParseWorkerEntryForTest(path.join(fixtureDir, 'missing-worker.cjs'));
    const result = await parseGitStatusOffMain({
      stdout: bigStatusStdout(),
      root: '/ws',
      topLevel: '/ws',
    });
    expect(result.branch).toBe('main');
  });
});
