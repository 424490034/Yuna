/**
 * 上下文装配性能基线（阈值断言 + 门禁接入）
 *
 * 口径：
 * - 装配 = 稳定前缀轮次复用（命中路径）+ 条目账本全量派生（deriveContextView）单次耗时；
 * - 规模档：200 / 1000 / 5000 条消息的混合历史（文本 / 工具对 / 压缩卡 / 分支卡 / 预算裁剪）；
 * - 阈值定档：实测基线 × 3 后再向上放宽（宁松勿紧，只拦数量级回退，不做微优化）；
 * - 缓存基线：同输入二次估算命中缓存后必须低于首次 1/3，防止绕过估算缓存；
 * - 稳定性：每档取 3 次最优，超阈值自动重测一次；YUNA_SKIP_PERF_GATE=1 显式跳过（输出警告）。
 */
import { estimateHistoryTokensAnchored } from '../../../chat/chatContextCore';
import { invalidateEstimateCache } from '../../../chat/tokenizer/tokenizerEstimateCache';
import { deriveContextView } from '../buildContext';
import type { ContextEntry } from '../types';
import {
  TRIM_TARGET_COUNT,
  buildMixedEntries,
  createPrefixReuseFixture,
  expectedCompactionCount,
  messageTextItems,
  type PrefixReuseFixture,
} from './helpers/contextPerfFixture';

/** 单用例超时上限（慢机 CI 余量；正常耗时远低于该值） */
jest.setTimeout(30_000);

/** 性能门禁豁免环境变量（仅显式置 1 时跳过阈值断言并输出警告） */
const PERF_GATE_SKIP_ENV = 'YUNA_SKIP_PERF_GATE';

/** 缓存命中比值上限（二次装配耗时 < 首次 × 该值） */
const CACHE_RATIO_LIMIT = 1 / 3;

/** 计时尝试次数（取最优值，压制调度噪声） */
const MEASURE_ATTEMPTS = 3;

/** 缓存基线规模（混合历史消息条数） */
const CACHE_SCALE_MESSAGES = 1000;

/** 缓存基线计量模型（路由到本地精确层，词表随依赖包分发、零网络） */
const CACHE_MODEL_ID = 'gpt-4o';

/**
 * 派生装配耗时阈值（毫秒）：实测基线 × 3 后再向上放宽定档，宁松勿紧
 *
 * 定档依据（2026-10-27 本机多轮实测，3 次最优）：
 * 200 条 0.22~0.46ms → 5ms；1000 条 0.79~0.92ms → 10ms；5000 条 1.95~6.06ms → 25ms。
 * 阈值对应约 10 倍以上基线余量（覆盖共享 CI 抖动），只拦数量级回退，不判微优化抖动。
 */
const DERIVE_BUDGET_MS: ReadonlyArray<{ messages: number; budgetMs: number }> = [
  { messages: 200, budgetMs: 5 },
  { messages: 1000, budgetMs: 10 },
  { messages: 5000, budgetMs: 25 },
];

/** 判定性能门禁是否被显式跳过 */
function isPerfGateSkipped(): boolean {
  return process.env[PERF_GATE_SKIP_ENV] === '1';
}

/**
 * 计时（毫秒）
 *
 * @param fn 待计时操作
 * @returns 耗时毫秒数
 */
function measure(fn: () => void): number {
  const start = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

/**
 * 取多次尝试最优耗时（毫秒）
 *
 * @param fn 待计时操作
 * @param attempts 尝试次数
 * @returns 最优耗时毫秒数
 */
function measureBest(fn: () => void, attempts: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < attempts; index += 1) {
    best = Math.min(best, measure(fn));
  }
  return best;
}

/**
 * 单轮装配（稳定前缀命中 + 全量派生）
 *
 * @param entries 条目账本
 * @param fixture 稳定前缀复用夹具
 */
function assembleTurn(entries: readonly ContextEntry[], fixture: PrefixReuseFixture): void {
  fixture.reuser.get(fixture.request, fixture.callbacks);
  deriveContextView(entries);
}

/**
 * 断言耗时不超过阈值（首测超限自动重测一次；显式豁免时仅告警）
 *
 * @param label 断言标签（日志定位用）
 * @param budgetMs 耗时阈值（毫秒）
 * @param attempt 单次计时尝试
 */
function expectWithinBudget(label: string, budgetMs: number, attempt: () => number): void {
  const first = attempt();
  console.log(`[perf] ${label}：实测 ${first.toFixed(2)}ms / 阈值 ${budgetMs}ms`);
  if (isPerfGateSkipped()) {
    console.warn(`[perf] 警告：${PERF_GATE_SKIP_ENV}=1 已显式跳过性能门禁（${label}）`);
    return;
  }
  if (first <= budgetMs) {
    return;
  }
  // 首测超限：重测一次，仍超限才判定失败（压制 CI 偶发抖动）
  const retried = attempt();
  console.log(`[perf] ${label}：首测超限，重测 ${retried.toFixed(2)}ms / 阈值 ${budgetMs}ms`);
  expect(retried).toBeLessThanOrEqual(budgetMs);
}

describe('上下文装配性能基线', () => {
  it('混合历史全量派生耗时不超过基线三倍阈值', () => {
    const fixture = createPrefixReuseFixture();
    for (const scale of DERIVE_BUDGET_MS) {
      const entries = buildMixedEntries(scale.messages);
      // 复用路径预建：首建后同输入必命中（测量只覆盖命中路径）
      fixture.reuser.get(fixture.request, fixture.callbacks);
      const warmed = fixture.reuser.get(fixture.request, fixture.callbacks);
      expect(warmed.compactionReused).toBe(true);
      // 产出规模一致性（防退化优化返回空视图或静默丢卡）
      const view = deriveContextView(entries);
      expect(view.stats.compactionCount).toBe(expectedCompactionCount(scale.messages));
      expect(view.stats.trimCount).toBe(TRIM_TARGET_COUNT);
      expect(view.items.length).toBeGreaterThan(0);
      // 单轮装配阈值断言（前缀命中 + 派生）
      expectWithinBudget(
        `派生装配 ${scale.messages} 条消息`,
        scale.budgetMs,
        () => measureBest(() => assembleTurn(entries, fixture), MEASURE_ATTEMPTS),
      );
    }
  });

  it('同输入二次装配命中估算缓存后耗时低于首次三分之一', () => {
    const entries = buildMixedEntries(CACHE_SCALE_MESSAGES);
    const items = messageTextItems(entries);
    // 计时装配 = 全量派生 + 历史估算（统一计量门面，含估算缓存）
    const assemble = (): void => {
      deriveContextView(entries);
      estimateHistoryTokensAnchored(items, 0, { modelId: CACHE_MODEL_ID });
    };
    // 冷/热耗时测量（冷态先失效缓存再计时，热态取多次最优）
    const measureRatio = (): { coldMs: number; warmMs: number } => {
      invalidateEstimateCache();
      const coldMs = measure(assemble);
      const warmMs = measureBest(assemble, MEASURE_ATTEMPTS);
      return { coldMs, warmMs };
    };
    const first = measureRatio();
    console.log(`[perf] 估算缓存基线（${CACHE_SCALE_MESSAGES} 条）：冷 ${first.coldMs.toFixed(2)}ms 热 ${first.warmMs.toFixed(2)}ms`);
    if (isPerfGateSkipped()) {
      console.warn(`[perf] 警告：${PERF_GATE_SKIP_ENV}=1 已显式跳过性能门禁（估算缓存基线）`);
      return;
    }
    // 首测超限：失效缓存后重测一次，仍超限才判定失败
    const ratioLimitMs = first.coldMs * CACHE_RATIO_LIMIT;
    const final = first.warmMs < ratioLimitMs ? first : measureRatio();
    expect(final.warmMs).toBeLessThan(final.coldMs * CACHE_RATIO_LIMIT);
  });
});
