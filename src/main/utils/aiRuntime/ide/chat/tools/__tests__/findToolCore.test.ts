/**
 * runFind 集成测试（真实 rg 进程 + 真实临时工作区）：
 * 验证「描述行为 → 得到文件与行区间」的级联链路，以及无索引、实时扫描的语义
 * （范围收窄、默认排除、无命中不误报、超时不挂起）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  FIND_MAX_RESULTS_CAP,
  FIND_MAX_RESULTS_DEFAULT,
  FIND_THRESHOLD,
  FIND_WEAK_SCORE,
  formatFindReport,
  normalizeFindMaxResults,
  runFind,
} from '../findToolCore';
import type { FindJudge } from '../../find/findJudgeRunner';
import { DEFAULT_SEARCH_SETTINGS } from '../../../../../../../shared/ide/searchSettings';

// info jest 环境的 AbortSignal 缺少部分静态方法：缺失时补最小实现
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}
if (typeof AbortSignal.any !== 'function') {
  AbortSignal.any = (signals: readonly AbortSignal[]): AbortSignal => {
    const controller = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort();
        break;
      }
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    return controller.signal;
  };
}

/** 建临时工作区（真实路径下新建，避免 Windows 短路名软链导致 rg 路径不一致） */
function makeWorkspace(): string {
  return fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'find-core-'));
}

/** 写文件（自动建父目录） */
function write(root: string, rel: string, content: string): void {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf-8');
}

describe('runFind 级联检索（真实 rg）', () => {
  let root = '';

  beforeAll(() => {
    root = makeWorkspace();
    // info 目标实现：同时包含 retry 与 backoff 两个概念
    write(
      root,
      'src/net/retryPolicy.ts',
      [
        'export interface RetryPolicy {',
        '  maxAttempts: number;',
        '}',
        '',
        'export function computeRetryBackoff(attempt: number): number {',
        '  const base = 250;',
        '  return base * 2 ** attempt;',
        '}',
        '',
        'export function shouldRetry(error: unknown): boolean {',
        '  return error instanceof Error;',
        '}',
        '',
      ].join('\n'),
    );
    // info 干扰项：只出现一次 retry，且与 backoff 无关
    write(root, 'src/ui/button.ts', 'export const retryLabel = "Retry";\n');
    // info 排除目录内的同名实现
    write(root, 'node_modules/fake/retry.ts', 'export function computeRetryBackoff() {}\n');
    write(root, 'src/net/notes.md', '# Retry backoff notes\n\ncomputeRetryBackoff multiplies by two.\n');
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('按行为描述定位到实现文件并给出可 read 的行区间', async () => {
    const outcome = await runFind({
      root,
      query: 'compute retry backoff',
      extraKeywords: [],
    });
    expect(outcome.stats.error).toBeUndefined();
    expect(outcome.keywords.length).toBeGreaterThan(0);
    expect(outcome.hits.length).toBeGreaterThan(0);
    // info 最强命中应是同时包含两个概念的实现文件
    expect(outcome.hits[0]?.rel).toBe('src/net/retryPolicy.ts');
    const range = outcome.hits[0]?.ranges[0];
    expect(range).toBeDefined();
    expect(range?.start).toBeGreaterThanOrEqual(1);
    expect(range?.end).toBeGreaterThanOrEqual(range?.start ?? 0);
    // info 摘要必须是源码原文，而不是编造的描述
    expect(outcome.hits[0]?.ranges.some((item) => item.snippet.includes('computeRetryBackoff'))).toBe(
      true,
    );
  });

  it('maxResults 限制返回命中数并附截断提示', async () => {
    const outcome = await runFind({
      root,
      query: 'compute retry backoff',
      extraKeywords: [],
      maxResults: 1,
    });
    expect(outcome.hits.length).toBeLessThanOrEqual(1);
    expect(outcome.text).toContain('showing first 1 hits');
  });

  it('词法回退同样使用可配阈值', async () => {
    const outcome = await runFind({
      root,
      query: 'compute retry backoff',
      extraKeywords: [],
      threshold: 1,
    });
    expect(outcome.threshold).toBe(1);
    expect(outcome.text).toContain('τ 1.00');
  });

  it('默认排除目录不参与检索（node_modules）', async () => {
    const outcome = await runFind({ root, query: 'computeRetryBackoff', extraKeywords: [] });
    expect(outcome.hits.map((hit) => hit.rel)).not.toContain('node_modules/fake/retry.ts');
  });

  it('范围收窄到子目录时只在该目录内检索', async () => {
    const outcome = await runFind({
      root,
      query: 'computeRetryBackoff',
      extraKeywords: [],
      scopePath: 'src/net',
    });
    expect(outcome.hits.length).toBeGreaterThan(0);
    expect(outcome.hits.every((hit) => hit.rel.startsWith('src/net/'))).toBe(true);
  });

  it('范围指向单个文件时只检索该文件', async () => {
    const outcome = await runFind({
      root,
      query: 'computeRetryBackoff',
      extraKeywords: [],
      scopePath: 'src/net/retryPolicy.ts',
    });
    expect(outcome.hits.map((hit) => hit.rel)).toEqual(['src/net/retryPolicy.ts']);
  });

  it('无命中时明确说明「不是不存在的证据」而不是报错', async () => {
    const outcome = await runFind({
      root,
      query: 'nonexistent behavior marker zzz',
      extraKeywords: [],
    });
    expect(outcome.stats.error).toBeUndefined();
    expect(outcome.hits).toEqual([]);
    expect(outcome.text).toContain('no hits');
    expect(outcome.text).toContain('not proof of absence');
  });

  it('查询不含可用关键词时直接返回空结果并给出指引', async () => {
    const outcome = await runFind({ root, query: 'how does the file do that', extraKeywords: [] });
    expect(outcome.keywords).toEqual([]);
    expect(outcome.hits).toEqual([]);
    expect(outcome.text).toContain('no usable keywords');
  });

  it('得分归一到 0-1 且不低于阈值，并明确标注不是概率', async () => {
    const outcome = await runFind({ root, query: 'compute retry backoff', extraKeywords: [] });
    expect(outcome.threshold).toBe(FIND_THRESHOLD);
    for (const hit of outcome.hits) {
      expect(hit.score).toBeGreaterThan(0);
      expect(hit.score).toBeLessThanOrEqual(1);
      for (const range of hit.ranges) {
        expect(range.score).toBeGreaterThanOrEqual(FIND_THRESHOLD);
        expect(range.score).toBeLessThanOrEqual(1);
      }
    }
    expect(outcome.text).toContain('NOT a probability');
  });

  it('报告包含统计与命中行，便于模型直接读取区间', async () => {
    const outcome = await runFind({ root, query: 'compute retry backoff', extraKeywords: [] });
    expect(outcome.text).toContain('scanned');
    expect(outcome.text).toMatch(/src\/net\/retryPolicy\.ts:\d+-\d+/);
  });

  /**
   * 回归：文件名命中查询标识、但正文窗口比别处的高频文件弱时，该文件不得被整份丢弃。
   * 旧实现用「全局最强窗口」归一区间分并在低于阈值时剔除文件，导致真正的实现文件消失。
   */
  it('文件名强命中但正文窗口不占优时仍必须上榜', async () => {
    const noisyRoot = makeWorkspace();
    try {
      // info 目标实现：文件名直指查询标识，正文很短（窗口分不可能高）
      write(
        noisyRoot,
        'src/net/retryPolicy.ts',
        "export const retryPolicy = 'a';\nexport const retryDelay = 1;\n",
      );
      // info 干扰项：生成物路径里同一关键词刷了极多次，单窗口得分远高于目标文件
      write(noisyRoot, 'public/vendor.js', `var retry = 0;${'retry += 1;'.repeat(800)}\n`);
      const outcome = await runFind({ root: noisyRoot, query: 'retry policy', extraKeywords: [] });
      expect(outcome.stats.error).toBeUndefined();
      expect(outcome.hits.length).toBeGreaterThan(0);
      expect(outcome.hits[0]?.rel).toBe('src/net/retryPolicy.ts');
      // info 区间分按本文件最强窗口归一：目标文件的最佳区间必须是 1.00
      expect(outcome.hits[0]?.ranges[0]?.score).toBe(1);
    } finally {
      fs.rmSync(noisyRoot, { recursive: true, force: true });
    }
  });

  it('命中文件数受上限约束，避免退化成内容倾倒', async () => {
    const manyRoot = makeWorkspace();
    try {
      for (let index = 0; index < 20; index += 1) {
        write(manyRoot, `src/many/marker${index}.ts`, `export const marker = ${index};\n`);
      }
      const outcome = await runFind({ root: manyRoot, query: 'marker', extraKeywords: [] });
      expect(outcome.stats.error).toBeUndefined();
      expect(outcome.hits.length).toBeGreaterThan(0);
      expect(outcome.hits.length).toBeLessThanOrEqual(FIND_MAX_RESULTS_DEFAULT);
    } finally {
      fs.rmSync(manyRoot, { recursive: true, force: true });
    }
  });

  it('词法路径只读取部分候选时附读取覆盖面提示', async () => {
    const covRoot = makeWorkspace();
    try {
      // 25 个文件都含同一词，超过词法候选读取上限，必须附覆盖面提示
      for (let index = 0; index < 25; index += 1) {
        write(covRoot, `src/cov${index}.ts`, `export const value_${index} = 'coverage-marker';\n`);
      }
      const outcome = await runFind({
        root: covRoot,
        query: 'coverage marker',
        extraKeywords: ['coverage-marker'],
      });
      expect(outcome.stats.error).toBeUndefined();
      expect(outcome.text).toMatch(/read top 20 of \d+ keyword candidates; other files may still match/);
    } finally {
      fs.rmSync(covRoot, { recursive: true, force: true });
    }
  });

  it('judge 级联路径遵守 max_results 并标记截断', async () => {
    const cascadeRoot = makeWorkspace();
    try {
      // 三个文件都包含 cascade-widget，假判官全部判命中
      for (let index = 0; index < 3; index += 1) {
        write(cascadeRoot, `src/j${index}.ts`, `export const item${index} = 'cascade-widget';\n`);
      }
      // 全部判为命中的假判官
      const judge: FindJudge = {
        kind: 'native',
        label: 'test',
        async judge(request) {
          const answers: Record<string, number> = {};
          for (const key of Object.keys(request.questions)) {
            answers[key] = 1;
          }
          return answers;
        },
      };
      const outcome = await runFind({
        root: cascadeRoot,
        query: 'cascade widget',
        extraKeywords: ['cascade-widget'],
        judge,
        maxResults: 1,
      });
      expect(outcome.hits).toHaveLength(1);
      expect(outcome.stats.truncated).toBe(true);
      expect(outcome.text).toContain('(showing first 1 hits of');
    } finally {
      fs.rmSync(cascadeRoot, { recursive: true, force: true });
    }
  });
});

describe('formatFindReport', () => {
  /** 构造单条命中（默认强证据） */
  function makeHit(score: number): {
    rel: string;
    score: number;
    lines: number;
    keywordHits: number;
    keywordTotal: number;
    ranges: { start: number; end: number; score: number; snippet: string }[];
  } {
    return {
      rel: 'src/a.ts',
      score,
      lines: 10,
      keywordHits: 2,
      keywordTotal: 2,
      ranges: [{ start: 1, end: 10, score: 1, snippet: 'const a = 1;' }],
    };
  }

  /** 弱证据：必须在命中行上显式标注，防被当成确认结论 */
  it('低于弱证据线标注 weak evidence，并汇总提示', () => {
    const text = formatFindReport({
      query: 'q',
      keywords: ['q'],
      hits: [makeHit(FIND_THRESHOLD)],
      stats: { filesScanned: 1, filesRead: 1, bytesRead: 10, truncated: false, timedOut: false, elapsedMs: 1 },
    });
    expect(text).toContain('weak evidence');
    expect(text).toContain('all hits are below the weak-evidence line');
  });

  it('强证据不标注弱证据', () => {
    const text = formatFindReport({
      query: 'q',
      keywords: ['q'],
      hits: [makeHit(FIND_WEAK_SCORE)],
      stats: { filesScanned: 1, filesRead: 1, bytesRead: 10, truncated: false, timedOut: false, elapsedMs: 1 },
    });
    expect(text).not.toContain('weak evidence');
  });

  it('无命中时说明不是不存在的证据', () => {
    const text = formatFindReport({
      query: 'q',
      keywords: ['q'],
      hits: [],
      stats: { filesScanned: 1, filesRead: 0, bytesRead: 0, truncated: false, timedOut: false, elapsedMs: 1 },
    });
    expect(text).toContain('no hits');
    expect(text).toContain('not proof of absence');
  });

  it('分数语义与区间归一说明必须出现在报告尾部', () => {
    const text = formatFindReport({
      query: 'q',
      keywords: ['q'],
      hits: [makeHit(FIND_WEAK_SCORE)],
      stats: { filesScanned: 1, filesRead: 1, bytesRead: 10, truncated: false, timedOut: false, elapsedMs: 1 },
    });
    expect(text).toContain('NOT a probability');
    expect(text).toContain('strength within its own file');
  });
});

describe('runFind 用户搜索设置', () => {
  it('search.exclude 生效（dist 命中被排除）', async () => {
    const customRoot = makeWorkspace();
    try {
      write(customRoot, 'src/retry.ts', 'export function computeRetryBackoff() { return 1; }\n');
      write(customRoot, 'dist/retry.ts', 'export function computeRetryBackoff() { return 1; }\n');
      const outcome = await runFind({
        root: customRoot,
        query: 'compute retry backoff',
        extraKeywords: ['computeRetryBackoff'],
        searchSettings: {
          ...DEFAULT_SEARCH_SETTINGS,
          searchExclude: ['**/dist'],
          aiUseIdeSearchSettings: true,
        },
      });
      const rels = outcome.hits.map((hit) => hit.rel);
      expect(rels).toContain('src/retry.ts');
      expect(rels).not.toContain('dist/retry.ts');
    } finally {
      fs.rmSync(customRoot, { recursive: true, force: true });
    }
  });
});
describe('normalizeFindMaxResults 默认与钳制', () => {
  it('未传参时默认 20（与工具描述 default 20 一致）', () => {
    expect(normalizeFindMaxResults(undefined)).toBe(20);
  });

  it('超过硬上限 50 时钳制到 50', () => {
    expect(normalizeFindMaxResults(100)).toBe(FIND_MAX_RESULTS_CAP);
  });

  it('显式传 12 时保留 12', () => {
    expect(normalizeFindMaxResults(12)).toBe(12);
  });

  it('非法值回退默认 20（0/负数/NaN）', () => {
    expect(normalizeFindMaxResults(0)).toBe(20);
    expect(normalizeFindMaxResults(-3)).toBe(20);
    expect(normalizeFindMaxResults(Number.NaN)).toBe(20);
  });
});
