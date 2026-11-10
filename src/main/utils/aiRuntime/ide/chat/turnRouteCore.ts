/**
 * turnRouteCore — 轮次路由纯核心（无 IO）。
 *
 * 决定一轮请求走普通代理、团队编排还是仅审查；
 * 显式团队模式优先，自动升级受开关与复杂度/diff 阈值约束。
 */

/** 轮次路由 */
export type TurnRoute = 'agent' | 'team' | 'review-only';

/** 自动升级阈值 */
export interface TeamUpgradeThresholds {
  /** 触发升级的最小变更行数 */
  minChangedLines: number;
  /** 触发升级的最小变更文件数 */
  minChangedFiles: number;
  /** 复杂请求判定的最小字符数 */
  minRequestChars: number;
}

/** 默认阈值（保守：大改动或多文件才升级） */
export const DEFAULT_TEAM_UPGRADE_THRESHOLDS: TeamUpgradeThresholds = {
  minChangedLines: 400,
  minChangedFiles: 5,
  minRequestChars: 240,
};

/** 路由输入 */
export interface TurnRouteInput {
  /** 请求的模式（渲染层 composer 传入） */
  requestedMode: unknown;
  /** 是否允许按复杂度自动升级 */
  autoUpgradeEnabled: boolean;
  /** 当前变更行数 */
  changedLines: number;
  /** 当前变更文件数 */
  changedFiles: number;
  /** 用户请求文本 */
  requestText: string;
  /** 是否为 /review 命令 */
  reviewCommand?: boolean;
  /** 阈值覆盖 */
  thresholds?: Partial<TeamUpgradeThresholds>;
}

/** 路由结论 */
export interface TurnRouteDecision {
  /** 目标路由 */
  route: TurnRoute;
  /** 判定原因（可观测） */
  reason: string;
}

/** 多交付物/并行/协作等复杂信号 */
const COMPLEXITY_PATTERNS: RegExp[] = [
  /\bfirst\b.{3,80}\bthen\b/i,
  /\bstep\s*\d/i,
  /\bphase\s*\d/i,
  /\bstage\s*\d/i,
  /第[一二三四五六七八九十\d]+步/,
  /先.{0,20}再.{0,20}/,
  /\bcollaborat(?:e|ing)\b\s+(?:with|on|to)\b/i,
  /\bcoordinat(?:e|ing)\b\s+(?:with|on|across|between|the\s+(?:team|agents?|workers?))\b/i,
  /\bin\s+parallel\b/i,
  /\bconcurrently\b/i,
  /并行.{0,10}(?:做|进行|执行|完成)/,
  /同时.{0,10}(?:做|进行|执行|完成)/,
];

/** 判定请求是否含复杂协作信号 */
export function isComplexRequest(text: string): boolean {
  const source = text ?? '';
  return COMPLEXITY_PATTERNS.some((pattern) => pattern.test(source));
}

/** 合并阈值覆盖（仅采纳合法数值，忽略 undefined/非法值） */
function resolveThresholds(overrides?: Partial<TeamUpgradeThresholds>): TeamUpgradeThresholds {
  const merged = { ...DEFAULT_TEAM_UPGRADE_THRESHOLDS };
  for (const key of Object.keys(merged) as Array<keyof TeamUpgradeThresholds>) {
    const value = overrides?.[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * 解析轮次路由：
 * - /review 命令优先走仅审查；
 * - 显式 team 模式恒走团队；
 * - 自动升级开启时，大 diff 或多文件达到阈值走团队；
 * - 复杂请求在变更量达到阈值一半时同样升级；
 * - 其余走普通代理。
 */
export function resolveTurnRoute(input: TurnRouteInput): TurnRouteDecision {
  if (input.reviewCommand === true) {
    return { route: 'review-only', reason: 'review-command' };
  }
  if (input.requestedMode === 'team') {
    return { route: 'team', reason: 'explicit-team' };
  }
  // info 显式只读/规划模式不被自动升级覆盖
  if (
    input.requestedMode === 'plan' ||
    input.requestedMode === 'ask' ||
    input.requestedMode === 'debug'
  ) {
    return { route: 'agent', reason: 'explicit-mode' };
  }
  if (!input.autoUpgradeEnabled) {
    return { route: 'agent', reason: 'auto-upgrade-disabled' };
  }
  const thresholds = resolveThresholds(input.thresholds);
  const changedLines = Math.max(0, input.changedLines);
  const changedFiles = Math.max(0, input.changedFiles);
  if (changedLines >= thresholds.minChangedLines && changedFiles >= thresholds.minChangedFiles) {
    return { route: 'team', reason: 'diff-threshold' };
  }
  if (
    isComplexRequest(input.requestText) &&
    (input.requestText ?? '').trim().length >= thresholds.minRequestChars &&
    changedLines >= Math.floor(thresholds.minChangedLines / 2)
  ) {
    return { route: 'team', reason: 'complex-request' };
  }
  return { route: 'agent', reason: 'below-threshold' };
}
