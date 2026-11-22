/**
 * Spotlight 本地排序核心测试：匹配优先级、路径权重、稳定兜底、边界与策略。
 */

import fs from 'node:fs';
import path from 'node:path';

import { rankSpotlight } from '../spotlightRankCore';
import { HARD_MAX_CANDIDATES, HARD_MAX_TOP_N, resolveSpotlightPolicy } from '../spotlightPolicyCore';
import type { SpotlightCandidate } from '../spotlightTypes';

// 启用策略（测试显式开启，验证默认关闭之外的排序行为）
const ENABLED_POLICY = { enabled: true } as const;

describe('rankSpotlight 匹配优先级', () => {
  it('精确命中优先于子串命中', () => {
    const candidates: SpotlightCandidate[] = [
      { id: 'substring', path: 'src/myAuthService.ts' },
      { id: 'exact', path: 'src/auth' },
    ];

    const result = rankSpotlight({ query: 'auth', candidates, policy: ENABLED_POLICY });

    expect(result.items.map((item) => item.candidate.id)).toEqual(['exact', 'substring']);
    expect(result.items[0]?.score.matchKind).toBe('exact');
  });

  it('basename 命中优先于深层目录命中', () => {
    const candidates: SpotlightCandidate[] = [
      { id: 'deep', path: 'packages/core/internal/auth/helpers.ts' },
      { id: 'shallow', path: 'auth.ts' },
    ];

    const result = rankSpotlight({ query: 'auth', candidates, policy: ENABLED_POLICY });

    expect(result.items.map((item) => item.candidate.id)).toEqual(['shallow', 'deep']);
  });

  it('同分时按 id 升序稳定兜底', () => {
    const candidates: SpotlightCandidate[] = [
      { id: 'b', path: 'a/shared.ts' },
      { id: 'a', path: 'b/shared.ts' },
    ];

    const result = rankSpotlight({ query: 'shared', candidates, policy: ENABLED_POLICY });

    expect(result.items.map((item) => item.candidate.id)).toEqual(['a', 'b']);
  });
});

describe('rankSpotlight 边界与上限', () => {
  it('返回条数受 top-N 限制并标记截断', () => {
    const candidates: SpotlightCandidate[] = Array.from({ length: 5 }, (_, index) => ({
      id: `item-${index}`,
      path: `src/auth-${index}.ts`,
    }));

    const result = rankSpotlight({
      query: 'auth',
      candidates,
      policy: { enabled: true, maxTopN: 2 },
    });

    expect(result.items).toHaveLength(2);
    expect(result.matched).toBe(5);
    expect(result.truncated).toBe(true);
  });

  it('候选数量受 maxCandidates 限制', () => {
    const candidates: SpotlightCandidate[] = Array.from({ length: 5 }, (_, index) => ({
      id: `item-${index}`,
      path: `src/auth-${index}.ts`,
    }));

    const result = rankSpotlight({
      query: 'auth',
      candidates,
      policy: { enabled: true, maxCandidates: 2 },
    });

    expect(result.considered).toBe(2);
    expect(result.matched).toBe(2);
  });

  it('空查询与空候选返回空结果', () => {
    const emptyQuery = rankSpotlight({
      query: '   ',
      candidates: [{ id: 'a', path: 'auth.ts' }],
      policy: ENABLED_POLICY,
    });
    const emptyCandidates = rankSpotlight({ query: 'auth', candidates: [], policy: ENABLED_POLICY });

    expect(emptyQuery.items).toEqual([]);
    expect(emptyQuery.matched).toBe(0);
    expect(emptyCandidates.items).toEqual([]);
    expect(emptyCandidates.considered).toBe(0);
  });

  it('可选时间信号可参与排序且结果确定', () => {
    const nowMs = 1_700_000_000_000;
    const candidates: SpotlightCandidate[] = [
      { id: 'old', path: 'src/authOld.ts', signals: { mtimeMs: nowMs - 90 * 24 * 60 * 60 * 1000 } },
      { id: 'new', path: 'src/authNew.ts', signals: { mtimeMs: nowMs } },
    ];

    const result = rankSpotlight({ query: 'auth', candidates, policy: ENABLED_POLICY, nowMs });

    expect(result.items.map((item) => item.candidate.id)).toEqual(['new', 'old']);
  });
});

describe('spotlightPolicyCore 默认关闭与本地限定', () => {
  it('缺省策略默认关闭且仅本地', () => {
    const policy = resolveSpotlightPolicy();

    expect(policy.enabled).toBe(false);
    expect(policy.localOnly).toBe(true);
    expect(policy.maxCandidates).toBeGreaterThan(0);
    expect(policy.maxTopN).toBeGreaterThan(0);
  });

  it('未显式开启时排序不执行', () => {
    const result = rankSpotlight({
      query: 'auth',
      candidates: [{ id: 'a', path: 'auth.ts' }],
    });

    expect(result.enabled).toBe(false);
    expect(result.items).toEqual([]);
    expect(result.matched).toBe(0);
  });

  it('覆盖无法关闭本地限定且上限被收敛到硬边界', () => {
    const policy = resolveSpotlightPolicy({
      enabled: true,
      localOnly: false,
      maxCandidates: 1_000_000,
      maxTopN: 0,
    });

    expect(policy.enabled).toBe(true);
    expect(policy.localOnly).toBe(true);
    expect(policy.maxCandidates).toBe(HARD_MAX_CANDIDATES);
    expect(policy.maxTopN).toBe(1);
    expect(HARD_MAX_TOP_N).toBeLessThan(HARD_MAX_CANDIDATES);
  });
});

describe('rankSpotlight 意图与去重', () => {
  it('返回查询意图标签且不改变既有排序', () => {
    const candidates: SpotlightCandidate[] = [
      { id: 'substring', path: 'src/myAuthService.ts' },
      { id: 'exact', path: 'src/auth' },
    ];

    const result = rankSpotlight({ query: 'auth', candidates, policy: ENABLED_POLICY });

    expect(result.intent.label).toBe('filename');
    expect(result.intent.tokens).toEqual(['auth']);
    expect(result.items.map((item) => item.candidate.id)).toEqual(['exact', 'substring']);
  });

  it('重复稳定 id 只保留首个候选', () => {
    const candidates: SpotlightCandidate[] = [
      { id: 'a', path: 'first/auth.ts' },
      { id: 'a', path: 'second/auth.ts' },
      { id: 'b', path: 'auth.ts' },
    ];

    const result = rankSpotlight({ query: 'auth', candidates, policy: ENABLED_POLICY });

    expect(result.considered).toBe(2);
    expect(result.items.map((item) => item.candidate.path)).toEqual(['auth.ts', 'first/auth.ts']);
  });

  it('全量重复候选去重后仅剩一条', () => {
    const candidates: SpotlightCandidate[] = [
      { id: 'same', path: 'a/auth.ts' },
      { id: 'same', path: 'b/auth.ts' },
    ];

    const result = rankSpotlight({ query: 'auth', candidates, policy: ENABLED_POLICY });

    expect(result.considered).toBe(1);
    expect(result.matched).toBe(1);
    expect(result.items).toHaveLength(1);
  });
});

describe('无外部评分与网络依赖', () => {
  it('核心源码不引用网络模块或外部评分客户端', () => {
    const coreDir = path.join(__dirname, '..');
    const sources = ['spotlightRankCore.ts', 'spotlightPolicyCore.ts', 'spotlightScoreCore.ts'].map((file) =>
      fs.readFileSync(path.join(coreDir, file), 'utf8'),
    );
    const bannedPatterns = [
      /from\s+['"](?:node:)?(?:http|https|net|dns|tls)['"]/,
      /require\(\s*['"](?:node:)?(?:http|https|net|dns|tls)['"]\s*\)/,
      /\baxios\b/,
      /\bfetch\s*\(/,
    ];

    for (const source of sources) {
      for (const pattern of bannedPatterns) {
        expect(source).not.toMatch(pattern);
      }
    }
  });
});
