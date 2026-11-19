/**
 * @jest-environment node
 */
// 调试包归档：tar.gz 生成、session/artifacts/logs/env 装入、日志尾部有界、损坏降级。
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as tar from 'tar';

import { buildDebugBundle } from '../debugBundleCore';
import {
  createDebugBundleArchive,
  DEBUG_BUNDLE_ARCHIVE_FILE_RE,
} from '../debugBundleArchive';

/** 构造归档所需的目录结构 */
async function setupWorkspace(root: string): Promise<{
  sessionFile: string;
  artifactsDir: string;
  logsDir: string;
  outputDir: string;
}> {
  const sessionFile = path.join(root, 'sessions', 'ws', 'thread-1.jsonl');
  await mkdir(path.dirname(sessionFile), { recursive: true });
  await writeFile(sessionFile, '{"role":"user","content":"hello"}\n', 'utf8');
  const artifactsDir = path.join(root, 'sessions', 'ws', 'thread-1');
  await mkdir(path.join(artifactsDir, 'files'), { recursive: true });
  await writeFile(path.join(artifactsDir, 'files', 'a.txt'), 'artifact', 'utf8');
  const logsDir = path.join(root, 'logs');
  await mkdir(logsDir, { recursive: true });
  await writeFile(path.join(logsDir, 'app.log'), 'line-1\nline-2\nline-3\n', 'utf8');
  const outputDir = path.join(root, 'reports');
  await mkdir(outputDir, { recursive: true });
  return { sessionFile, artifactsDir, logsDir, outputDir };
}

/** 解压归档到目标目录 */
async function extract(file: string, target: string): Promise<void> {
  await tar.x({ file, cwd: target });
}

/** 列出归档条目 */
async function listEntries(file: string): Promise<string[]> {
  const entries: string[] = [];
  await tar.t({ file, onReadEntry: (entry) => entries.push(entry.path) });
  return entries;
}

describe('调试包 tar.gz 归档', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'debug-archive-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('归档包含 session/artifacts/logs/env 且产物为 tar.gz', async () => {
    const dirs = await setupWorkspace(root);
    const bundle = buildDebugBundle({ events: [{ type: 'turn' }] }, () => 1_700_000_000_000);
    const result = await createDebugBundleArchive({
      dir: dirs.outputDir,
      threadId: 'thread-1',
      bundle,
      sessionFile: dirs.sessionFile,
      artifactsDir: dirs.artifactsDir,
      logsDir: dirs.logsDir,
      env: { NODE_ENV: 'test', OPENAI_API_KEY: 'sk-secret' },
      now: () => 1_700_000_000_000,
    });
    expect(result.path).toBeTruthy();
    expect(DEBUG_BUNDLE_ARCHIVE_FILE_RE.test(path.basename(result.path as string))).toBe(true);
    expect(result.degraded).toBe(false);
    const archiveStat = await stat(result.path as string);
    expect(archiveStat.size).toBeGreaterThan(0);

    const entries = await listEntries(result.path as string);
    expect(entries).toEqual(
      expect.arrayContaining([
        'session.jsonl',
        'artifacts/files/a.txt',
        'logs.txt',
        'env.json',
        'debug-bundle.json',
      ]),
    );

    const extractDir = path.join(root, 'extracted');
    await mkdir(extractDir, { recursive: true });
    await extract(result.path as string, extractDir);
    expect(await readFile(path.join(extractDir, 'session.jsonl'), 'utf8')).toContain('hello');
    expect(await readFile(path.join(extractDir, 'artifacts/files/a.txt'), 'utf8')).toBe('artifact');
    const logs = await readFile(path.join(extractDir, 'logs.txt'), 'utf8');
    expect(logs).toContain('line-3');
    const env = JSON.parse(await readFile(path.join(extractDir, 'env.json'), 'utf8')) as Record<string, string>;
    expect(env.NODE_ENV).toBe('test');
    expect(env.OPENAI_API_KEY).toBe('[REDACTED]');
  });

  it('日志文件超过上限时只保留尾部 5000 行', async () => {
    const dirs = await setupWorkspace(root);
    const huge = Array.from({ length: 5200 }, (_, index) => `row-${index}`).join('\n');
    await writeFile(path.join(dirs.logsDir, 'huge.log'), huge, 'utf8');
    const bundle = buildDebugBundle({}, () => 1_700_000_000_000);
    const result = await createDebugBundleArchive({
      dir: dirs.outputDir,
      threadId: 'thread-1',
      bundle,
      logsDir: dirs.logsDir,
      now: () => 1_700_000_000_000,
    });
    const extractDir = path.join(root, 'extracted-huge');
    await mkdir(extractDir, { recursive: true });
    await extract(result.path as string, extractDir);
    const logs = await readFile(path.join(extractDir, 'logs.txt'), 'utf8');
    const lines = logs.split('\n').filter((line) => line.startsWith('row-'));
    expect(lines.length).toBeLessThanOrEqual(5000);
    expect(logs).toContain('row-5199');
  });

  it('缺失 session/artifacts/logs 仍生成归档并记录告警', async () => {
    const dirs = await setupWorkspace(root);
    const result = await createDebugBundleArchive({
      dir: dirs.outputDir,
      threadId: 'thread-missing',
      bundle: buildDebugBundle({}, () => 1_700_000_000_000),
      sessionFile: path.join(root, 'not-exist.jsonl'),
      artifactsDir: path.join(root, 'not-exist-artifacts'),
      logsDir: path.join(root, 'not-exist-logs'),
      now: () => 1_700_000_000_000,
    });
    expect(result.path).toBeTruthy();
    expect(result.warnings.length).toBeGreaterThan(0);
    const entries = await listEntries(result.path as string);
    expect(entries).toContain('debug-bundle.json');
  });

  it('目标目录不可写时降级返回空路径而不抛错', async () => {
    await setupWorkspace(root);
    const notDir = path.join(root, 'blocked');
    await writeFile(notDir, 'x', 'utf8');
    const result = await createDebugBundleArchive({
      dir: notDir,
      threadId: 'thread-1',
      bundle: buildDebugBundle({}, () => 1_700_000_000_000),
      now: () => 1_700_000_000_000,
    });
    expect(result.path).toBeNull();
    expect(result.degraded).toBe(true);
  });
});

