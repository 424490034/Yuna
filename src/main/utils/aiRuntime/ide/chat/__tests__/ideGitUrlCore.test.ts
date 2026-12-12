/**
 * git:// 协议测试 — URL 解析、资源渲染、大 patch 溢出 local://。
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { parseInternalUrl } from '../ideUrlParseCore';
import { parseGitUrl } from '../ideGitUrlParseCore';
import { IdeGitUrlHandler } from '../ideGitUrlCore';
import { spillUrl } from '../localSpillCore';
import type { GitRunner, GitRunResult } from '../ideGitRunnerCore';
import type { ResolveContext } from '../ideUrlRouterTypes';

/** 构造固定结果执行器（按首参分派；未命中返回 128） */
function runnerOf(handlers: Record<string, (args: string[]) => GitRunResult>): GitRunner {
  return async (args) => {
    const handler = handlers[args[0] ?? ''];
    return handler ? handler(args) : { stdout: '', stderr: `unexpected git ${args.join(' ')}`, exitCode: 128 };
  };
}

/** 成功结果 */
function ok(stdout: string): GitRunResult {
  return { stdout, stderr: '', exitCode: 0 };
}

describe('parseGitUrl', () => {
  it('裸 git:// 为概览', () => {
    expect(parseGitUrl(parseInternalUrl('git://'))).toEqual({ kind: 'overview' });
  });

  it('status 解析 untracked 与 path', () => {
    const parsed = parseGitUrl(parseInternalUrl('git://status?untracked=all&path=src'));
    expect(parsed).toEqual({ kind: 'status', untracked: 'all', paths: ['src'] });
  });

  it('log 解析 limit/path/grep', () => {
    const parsed = parseGitUrl(parseInternalUrl('git://log/main?limit=5&path=a.ts&grep=fix'));
    expect(parsed).toMatchObject({ kind: 'log', target: 'main', limit: 5, paths: ['a.ts'], grep: 'fix' });
  });

  it('diff 解析 staged / 区间 / stat', () => {
    expect(parseGitUrl(parseInternalUrl('git://diff/staged?stat=1'))).toMatchObject({
      kind: 'diff',
      mode: 'staged',
      statOnly: true,
    });
    expect(parseGitUrl(parseInternalUrl('git://diff/a..b'))).toMatchObject({
      kind: 'diff',
      mode: 'range',
      base: 'a',
      head: 'b',
    });
  });

  it('show 以首个冒号切分修订与路径', () => {
    expect(parseGitUrl(parseInternalUrl('git://show/HEAD:src/a.ts'))).toEqual({
      kind: 'show',
      rev: 'HEAD',
      path: 'src/a.ts',
    });
  });

  it('未知资源报错', () => {
    expect(() => parseGitUrl(parseInternalUrl('git://blame/x'))).toThrow(/Unknown git:\/\//);
  });
});

describe('IdeGitUrlHandler.resolve', () => {
  const cwd = process.cwd();

  it('status 渲染分支与条目', async () => {
    const handler = new IdeGitUrlHandler(
      runnerOf({
        status: () => ok(' M src/a.ts\n?? new.ts\n'),
        'rev-parse': () => ok('main\n'),
      }),
    );
    const resource = await handler.resolve(parseInternalUrl('git://status'), { cwd });
    expect(resource.content).toContain('Git status (main)');
    expect(resource.content).toContain('src/a.ts');
    expect(resource.content).toContain('new.ts');
  });

  it('log 渲染提交行', async () => {
    const handler = new IdeGitUrlHandler(
      runnerOf({ log: () => ok('abcdef1234567890\tAlice\t2026-01-01\tfix: x\n') }),
    );
    const resource = await handler.resolve(parseInternalUrl('git://log'), { cwd });
    expect(resource.content).toContain('`abcdef1234`');
    expect(resource.content).toContain('fix: x');
  });

  it('diff 内联小 patch', async () => {
    const handler = new IdeGitUrlHandler(
      runnerOf({
        diff: (args) => (args.includes('--stat') ? ok(' a.ts | 1 +\n') : ok('diff --git a/a.ts b/a.ts\n')),
      }),
    );
    const resource = await handler.resolve(parseInternalUrl('git://diff'), { cwd });
    expect(resource.content).toContain('## Stats');
    expect(resource.content).toContain('## Patch');
    expect(resource.content).toContain('```diff');
  });

  it('stat=1 仅输出统计', async () => {
    const handler = new IdeGitUrlHandler(runnerOf({ diff: () => ok(' a.ts | 1 +\n') }));
    const resource = await handler.resolve(parseInternalUrl('git://diff?stat=1'), { cwd });
    expect(resource.content).toContain('## Stats');
    expect(resource.content).not.toContain('## Patch');
  });

  it('show 文件内容', async () => {
    const handler = new IdeGitUrlHandler(
      runnerOf({
        'cat-file': (args) => ok(args.includes('-s') ? '20\n' : 'blob\n'),
        show: () => ok('export const x = 1;\n'),
      }),
    );
    const resource = await handler.resolve(parseInternalUrl('git://show/HEAD:src/a.ts'), { cwd });
    expect(resource.content).toContain('src/a.ts @ HEAD');
    expect(resource.content).toContain('export const x = 1;');
  });

  it('show 目录列表', async () => {
    const handler = new IdeGitUrlHandler(
      runnerOf({
        'cat-file': () => ok('tree\n'),
        'ls-tree': () => ok('100644 blob abc123\ta.ts\n'),
      }),
    );
    const resource = await handler.resolve(parseInternalUrl('git://show/HEAD:src'), { cwd });
    expect(resource.content).toContain('`a.ts`');
  });
});

describe('大 patch 溢出 local://', () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'yuna-git-spill-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('超过 64 KiB 的 patch 写入 local://<N>.log 并在正文引用', async () => {
    const bigLine = `+${'x'.repeat(200)}\n`;
    const patch = bigLine.repeat(500);
    const handler = new IdeGitUrlHandler(
      runnerOf({
        diff: (args) => (args.includes('--stat') ? ok(' a.ts | 500 +\n') : ok(patch)),
      }),
    );
    const context: ResolveContext = {
      cwd: process.cwd(),
      localProtocolOptions: { sessionId: 'spill-test', overrideRoot: root },
    };
    const resource = await handler.resolve(parseInternalUrl('git://diff'), context);
    const match = /local:\/\/(\d+)\.log/.exec(resource.content);
    expect(match).not.toBeNull();
    const id = Number(match?.[1]);
    expect(resource.content).toContain(spillUrl(id));
    const files = readdirSync(root);
    expect(files).toContain(`${id}.log`);
    expect(readFileSync(path.join(root, `${id}.log`), 'utf8')).toBe(patch);
  });
});
