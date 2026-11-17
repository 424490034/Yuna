/**
 * reviewDiffCollectService 单测 — PR diff 按 fetchedAt 冻结、反复审查取新快照与非 git 目录容错
 */

import {
  collectPrDiff,
  collectWorkspaceDiff,
  type GitCommandResult,
  type ReviewDiffCollectDeps,
} from '../reviewDiffCollectService';
import { createInMemoryReviewDiffGenerationStore } from '../reviewDiffGenerationCore';

/** 采集桩状态 */
interface DiffCollectorState {
  /** 当前完整 diff 正文 */
  fullDiff: string;
  /** 当前变更文件清单 */
  names: string;
  /** 完整 diff 执行次数 */
  fullCalls: number;
}

/** 构造可控 git 与时钟依赖 */
function makeDeps(state: DiffCollectorState, now: () => number): ReviewDiffCollectDeps {
  const runGit = async (_root: string, args: string[]): Promise<GitCommandResult> => {
    if (args.includes('--name-only')) {
      return { ok: true, stdout: state.names, notRepo: false };
    }
    if (args.includes('--unified=3')) {
      state.fullCalls += 1;
      return { ok: true, stdout: state.fullDiff, notRepo: false };
    }
    return { ok: true, stdout: '', notRepo: false };
  };
  return { runGit, now, store: createInMemoryReviewDiffGenerationStore() };
}

describe('collectPrDiff — 按 fetchedAt 冻结', () => {
  it('每次未指定代次的审查都重新抓取，不复用旧快照', async () => {
    const state: DiffCollectorState = {
      fullDiff: 'diff --git a/a.ts b/a.ts\n+first',
      names: 'a.ts\n',
      fullCalls: 0,
    };
    let clock = 1_000;
    const deps = makeDeps(state, () => clock);
    const first = await collectPrDiff({ root: '/repo', baseSha: 'abc' }, deps);
    expect(first.failed).toBe(false);
    expect(first.fetchedAt).toBe(1_000);
    expect(first.diff).toContain('+first');

    state.fullDiff = 'diff --git a/a.ts b/a.ts\n+second';
    clock = 2_000;
    const second = await collectPrDiff({ root: '/repo', baseSha: 'abc' }, deps);
    expect(second.failed).toBe(false);
    expect(second.fetchedAt).toBe(2_000);
    expect(second.diff).toContain('+second');
    expect(state.fullCalls).toBe(2);

    // info 多个代次并存：旧审查仍可按自己的 fetchedAt 读回原快照
    const pinnedFirst = await collectPrDiff(
      { root: '/repo', baseSha: 'abc', fetchedAt: first.fetchedAt },
      deps,
    );
    expect(pinnedFirst.failed).toBe(false);
    expect(pinnedFirst.diff).toContain('+first');
    expect(state.fullCalls).toBe(2);
  });

  it('按 fetchedAt 钉住时读取冻结快照，不再执行完整 diff', async () => {
    const state: DiffCollectorState = {
      fullDiff: 'diff --git a/a.ts b/a.ts\n+frozen',
      names: 'a.ts\n',
      fullCalls: 0,
    };
    const deps = makeDeps(state, () => 5_000);
    const first = await collectPrDiff({ root: '/repo', baseSha: 'abc' }, deps);
    expect(first.fetchedAt).toBe(5_000);
    expect(state.fullCalls).toBe(1);

    const pinned = await collectPrDiff(
      { root: '/repo', baseSha: 'abc', fetchedAt: first.fetchedAt },
      deps,
    );
    expect(pinned.failed).toBe(false);
    expect(pinned.diff).toBe(first.diff);
    expect(pinned.fetchedAt).toBe(5_000);
    expect(state.fullCalls).toBe(1);
  });

  it('钉住的代次不存在时显式失败，不回退实时抓取', async () => {
    const state: DiffCollectorState = {
      fullDiff: 'diff --git a/a.ts b/a.ts\n+live',
      names: 'a.ts\n',
      fullCalls: 0,
    };
    const deps = makeDeps(state, () => 5_000);
    await collectPrDiff({ root: '/repo', baseSha: 'abc' }, deps);
    const missing = await collectPrDiff(
      { root: '/repo', baseSha: 'abc', fetchedAt: 1_234 },
      deps,
    );
    expect(missing.failed).toBe(true);
    expect(state.fullCalls).toBe(1);
  });
});

describe('collectWorkspaceDiff — 非 git 目录容错', () => {
  it('目录不是 git 仓库时按无改动处理而非采集失败', async () => {
    const deps: ReviewDiffCollectDeps = {
      runGit: async () => ({ ok: false, stdout: '', notRepo: true }),
      now: () => 1_000,
      store: createInMemoryReviewDiffGenerationStore(),
    };
    const result = await collectWorkspaceDiff('/not-a-repo', deps);
    expect(result.failed).toBe(false);
    expect(result.diff).toBe('');
  });
});
