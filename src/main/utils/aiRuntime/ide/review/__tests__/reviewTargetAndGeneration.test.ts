/**
 * 审查目标解析 / 只读临时 checkout / PR diff 冻结代际单测（均为桩，不联网）。
 */

import path from 'node:path';

import {
  buildReviewCloneUrl,
  buildReviewHeadRef,
  preparePrCheckout,
  resolveExternalCheckout,
  type ReviewCheckoutDeps,
} from '../reviewCheckoutService';
import {
  computeReviewDiffGenerationKey,
  createInMemoryReviewDiffGenerationStore,
  resolveFrozenReviewDiff,
} from '../reviewDiffGenerationCore';
import {
  buildRepositoryInstruction,
  parseReviewPrRef,
  parseReviewTargetArgs,
} from '../reviewTargetCore';

/** 构造只读 git 桩与 IO 桩 */
function createCheckoutDeps(options: {
  /** 克隆命令是否失败 */
  failClone?: boolean;
  /** 临时目录清理是否失败 */
  failCleanup?: boolean;
  /** git 标准输出覆盖 */
  outputs?: Record<string, string>;
}): { deps: ReviewCheckoutDeps; calls: string[][]; removed: () => boolean } {
  const calls: string[][] = [];
  let removedCount = 0;
  const deps: ReviewCheckoutDeps = {
    git: {
      async run(args) {
        calls.push(args);
        if (options.failClone && args[0] === 'clone') {
          throw new Error('clone failed');
        }
        const joined = args.join(' ');
        for (const [key, value] of Object.entries(options.outputs ?? {})) {
          if (joined.includes(key)) {
            return value;
          }
        }
        return '';
      },
    },
    makeTempDir: async (prefix) => `/tmp/${prefix}-fixed`,
    removeTempDir: async () => {
      removedCount += 1;
      if (options.failCleanup) {
        throw new Error('locked');
      }
    },
    isDirectory: async () => true,
    homeDir: () => '/home/tester',
  };
  return { deps, calls, removed: () => removedCount > 0 };
}

describe('parseReviewTargetArgs', () => {
  it('解析外部 checkout、PR 引用与补充重点', () => {
    expect(parseReviewTargetArgs(['./repo', 'acme/app#7', '检查鉴权'])).toEqual({
      checkoutDir: './repo',
      pr: { repo: 'acme/app', number: 7, raw: 'acme/app#7' },
      focus: '检查鉴权',
    });
  });

  it('解析 pr:// 与 GitHub PR 页面地址', () => {
    expect(parseReviewPrRef('pr://acme/app/9')).toEqual({ repo: 'acme/app', number: 9, raw: 'pr://acme/app/9' });
    expect(parseReviewPrRef('https://github.com/acme/app/pull/3.')).toEqual({
      repo: 'acme/app',
      number: 3,
      raw: 'https://github.com/acme/app/pull/3',
    });
    expect(parseReviewPrRef('not-a-ref')).toBeUndefined();
  });

  it('无目标参数时保留补充重点', () => {
    expect(parseReviewTargetArgs(['只看并发安全'])).toEqual({ focus: '只看并发安全' });
  });
});

describe('buildRepositoryInstruction', () => {
  it('说明仓库根、路径基准与只读约束', () => {
    const text = buildRepositoryInstruction({ root: '/tmp/checkout', pr: { repo: 'acme/app', number: 5, raw: 'x' } });
    expect(text).toContain('PR acme/app#5');
    expect(text).toContain('/tmp/checkout');
    expect(text).toContain('只读');
    expect(text).toContain('禁止修改');
  });
});

describe('checkout 地址与引用', () => {
  it('无 host 前缀按 GitHub 拼接，带 host 前缀原样拼接', () => {
    expect(buildReviewCloneUrl('acme/app')).toBe('https://github.com/acme/app.git');
    expect(buildReviewCloneUrl('ghe.example.com/acme/app')).toBe('https://ghe.example.com/acme/app.git');
  });

  it('GitHub 用 pull 引用，GitLab 用 merge-requests 引用', () => {
    expect(buildReviewHeadRef({ repo: 'acme/app', number: 7, raw: '' })).toBe('refs/pull/7/head');
    expect(buildReviewHeadRef({ repo: 'ghe.example.com/acme/app', number: 8, raw: '' })).toBe('refs/pull/8/head');
    expect(buildReviewHeadRef({ repo: 'gitlab.example.com/group/app', number: 9, raw: '' })).toBe(
      'refs/merge-requests/9/head',
    );
  });
});

describe('preparePrCheckout', () => {
  it('克隆并检出 PR head，解析基准提交', async () => {
    const { deps, calls } = createCheckoutDeps({ outputs: { 'merge-base': 'abc1234\n' } });
    const prepared = await preparePrCheckout({ ref: { repo: 'acme/app', number: 7, raw: 'acme/app#7' }, deps });
    expect(prepared.root).toBe('/tmp/yuna-review-pr-fixed');
    expect(prepared.baseSha).toBe('abc1234');
    expect(prepared.repositoryInstruction).toContain('/tmp/yuna-review-pr-fixed');
    expect(calls.some((args) => args[0] === 'clone')).toBe(true);
    expect(calls.some((args) => args.includes('refs/pull/7/head'))).toBe(true);
    expect(calls.some((args) => args.includes('--detach'))).toBe(true);
    await prepared.dispose();
  });

  it('清理失败不影响主流程', async () => {
    const { deps } = createCheckoutDeps({ outputs: { 'merge-base': 'abc1234\n' }, failCleanup: true });
    const prepared = await preparePrCheckout({ ref: { repo: 'acme/app', number: 7, raw: '' }, deps });
    await expect(prepared.dispose()).resolves.toBeUndefined();
  });

  it('准备失败时清理临时目录并上抛', async () => {
    const { deps, removed } = createCheckoutDeps({ failClone: true });
    await expect(preparePrCheckout({ ref: { repo: 'acme/app', number: 7, raw: '' }, deps })).rejects.toThrow(
      'clone failed',
    );
    expect(removed()).toBe(true);
  });
});

describe('resolveExternalCheckout', () => {
  it('解析相对目录并校验 git 工作区', async () => {
    const { deps, calls } = createCheckoutDeps({ outputs: { '--is-inside-work-tree': 'true\n' } });
    const prepared = await resolveExternalCheckout({ dir: './repo', sessionCwd: '/work', deps });
    expect(prepared.root).toBe(path.resolve('/work', './repo'));
    expect(prepared.repositoryInstruction).toContain(prepared.root);
    expect(calls.some((args) => args.includes('--is-inside-work-tree'))).toBe(true);
    await prepared.dispose();
  });

  it('非 git 目录抛出明确错误', async () => {
    const { deps } = createCheckoutDeps({ outputs: { '--is-inside-work-tree': 'false\n' } });
    await expect(resolveExternalCheckout({ dir: '/work/repo', sessionCwd: '/work', deps })).rejects.toThrow(
      '不是 git 仓库',
    );
  });
});

describe('PR diff 冻结代际', () => {
  it('文件顺序无关，基准或文件集合变化产生新键', () => {
    const first = computeReviewDiffGenerationKey({ baseSha: 'abc', files: ['b.ts', 'a.ts'] });
    const reordered = computeReviewDiffGenerationKey({ baseSha: 'abc', files: ['a.ts', 'b.ts'] });
    const otherBase = computeReviewDiffGenerationKey({ baseSha: 'def', files: ['a.ts', 'b.ts'] });
    const otherFiles = computeReviewDiffGenerationKey({ baseSha: 'abc', files: ['a.ts', 'c.ts'] });
    expect(first).toBe(reordered);
    expect(first).not.toBe(otherBase);
    expect(first).not.toBe(otherFiles);
  });

  it('同基准与文件集合复用已冻结 diff', async () => {
    const store = createInMemoryReviewDiffGenerationStore();
    let loads = 0;
    const first = await resolveFrozenReviewDiff({
      store,
      descriptor: { baseSha: 'abc', files: ['a.ts', 'b.ts'] },
      load: async () => {
        loads += 1;
        return 'frozen-diff';
      },
      now: 1_000,
    });
    const second = await resolveFrozenReviewDiff({
      store,
      descriptor: { baseSha: 'abc', files: ['b.ts', 'a.ts'] },
      load: async () => {
        loads += 1;
        return 'fresh-diff';
      },
      now: 2_000,
    });
    expect(first.reused).toBe(false);
    expect(second.reused).toBe(true);
    expect(loads).toBe(1);
    expect(second.snapshot.rawDiff).toBe('frozen-diff');
  });

  it('基准提交或文件集合变化时失效重建', async () => {
    const store = createInMemoryReviewDiffGenerationStore();
    let loads = 0;
    const load = async (): Promise<string> => {
      loads += 1;
      return `diff-${loads}`;
    };
    await resolveFrozenReviewDiff({ store, descriptor: { baseSha: 'abc', files: ['a.ts'] }, load, now: 1 });
    const baseChanged = await resolveFrozenReviewDiff({
      store,
      descriptor: { baseSha: 'def', files: ['a.ts'] },
      load,
      now: 2,
    });
    const filesChanged = await resolveFrozenReviewDiff({
      store,
      descriptor: { baseSha: 'abc', files: ['a.ts', 'b.ts'] },
      load,
      now: 3,
    });
    expect(baseChanged.reused).toBe(false);
    expect(filesChanged.reused).toBe(false);
    expect(loads).toBe(3);
  });

  it('超过有效期后失效重建', async () => {
    const store = createInMemoryReviewDiffGenerationStore();
    let loads = 0;
    const load = async (): Promise<string> => {
      loads += 1;
      return `diff-${loads}`;
    };
    await resolveFrozenReviewDiff({ store, descriptor: { baseSha: 'abc', files: ['a.ts'] }, load, now: 0, ttlMs: 10 });
    const refreshed = await resolveFrozenReviewDiff({
      store,
      descriptor: { baseSha: 'abc', files: ['a.ts'] },
      load,
      now: 11,
      ttlMs: 10,
    });
    expect(refreshed.reused).toBe(false);
    expect(loads).toBe(2);
  });
});
