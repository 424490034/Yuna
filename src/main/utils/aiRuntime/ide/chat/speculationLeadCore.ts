/**
 * speculationLeadCore — 投机压缩 lead 派生纯核心（洋葱圈 Core 层）
 *
 * 职责：投机压缩预生成起点由压缩阈值派生（阈值 × 比例，floor/cap 钳制），
 * 替代固定比例起点——固定比例在大窗口上投机过早（预生成结果过期作废）、
 * 小窗口上投机过晚（来不及隐藏摘要延迟）；lead 带随阈值缩放，
 * floor 保证极小阈值仍有可用投机带，cap 约束快照后追加历史的规模上限。
 *
 * 投机只在首个可用压缩方法需要 LLM 摘要时触发：本地方法（位图归档 / 机械裁剪）
 * 瞬时完成，为其预生成摘要只会产生额外真实请求。
 */

import type { IdeCompactionMethod } from './compactionMethodOrderCore';

/** lead 占压缩阈值的比例 */
export const SPECULATION_LEAD_FRACTION = 0.125;

/** lead 下限（token）：极小阈值的投机带兜底 */
export const SPECULATION_LEAD_MIN_TOKENS = 8_192;

/** lead 上限（token）：约束预生成快照之后追加历史的规模上限 */
export const SPECULATION_LEAD_MAX_TOKENS = 32_000;

/** 投机可受益的压缩方法（需要 LLM 摘要预生成） */
export type SpeculationMethod = Extract<IdeCompactionMethod, 'remote' | 'handoff' | 'soft'>;

/** 派生投机 lead（token）：clamp(floor(阈值 × 比例), 下限, 上限) */
export function resolveSpeculationLeadTokens(thresholdTokens: number): number {
  return Math.min(
    SPECULATION_LEAD_MAX_TOKENS,
    Math.max(
      SPECULATION_LEAD_MIN_TOKENS,
      Math.floor(thresholdTokens * SPECULATION_LEAD_FRACTION),
    ),
  );
}

/** 投机压缩就绪判定：阈值与用量均为正、且用量进入投机带 [阈值 − lead, ∞) 即就绪 */
export function isSpeculationArmed(usedTokens: number, thresholdTokens: number): boolean {
  if (!(thresholdTokens > 0) || !(usedTokens > 0)) {
    return false;
  }
  return usedTokens >= thresholdTokens - resolveSpeculationLeadTokens(thresholdTokens);
}

/**
 * 解析首个值得投机的压缩方法
 *
 * 首个可用方法为本地方法（snapcompact / shake）时直接返回 undefined：
 * 本地方法无需等待 LLM，为其预生成摘要属额外真实请求。
 *
 * @param methods 压缩方法顺序（已按设置域解析）
 * @param options 能力过滤（remoteAvailable=false 时跳过原生压缩，继续看后续方法）
 * @returns 需要 LLM 摘要的投机方法；本地方法优先或无可投机方法时 undefined
 */
export function resolveSpeculationMethod(
  methods: readonly IdeCompactionMethod[],
  options?: { remoteAvailable?: boolean },
): SpeculationMethod | undefined {
  for (const method of methods) {
    if (method === 'remote') {
      if (options?.remoteAvailable === false) {
        continue;
      }
      return 'remote';
    }
    if (method === 'handoff' || method === 'soft') {
      return method;
    }
    // info 本地方法（snapcompact / shake）瞬时完成：不投机，避免额外真实请求
    return undefined;
  }
  return undefined;
}

/** 上下文超限预判入参 */
export interface ContextOverrunInput {
  /** 当前上下文用量（token） */
  usedTokens: number;
  /** 模型上下文窗口（token；0/非法值不判定） */
  contextWindowTokens: number;
  /** 预留输出预算（token；缺省 0） */
  outputTokens?: number;
  /** 安全余量（token；缺省 0） */
  reserveTokens?: number;
}

/** 上下文超限预判结论 */
export interface ContextOverrunResult {
  /** 是否已超窗 */
  overrun: boolean;
  /** 本请求占用（用量 + 输出 + 余量） */
  projectedTokens: number;
  /** 可用窗口 */
  limitTokens: number;
  /** 超出量（未超窗为 0） */
  overrunTokens: number;
}

/**
 * 预判本请求是否超窗。
 * @param input 用量、窗口、输出预算与安全余量
 * @returns 超窗结论
 */
export function countContextOverrun(input: ContextOverrunInput): ContextOverrunResult {
  const windowTokens =
    Number.isFinite(input.contextWindowTokens) && input.contextWindowTokens > 0
      ? Math.floor(input.contextWindowTokens)
      : 0;
  const outputTokens = Math.max(0, Math.round(input.outputTokens ?? 0));
  const reserveTokens = Math.max(0, Math.round(input.reserveTokens ?? 0));
  const usedTokens = Math.max(0, Math.round(input.usedTokens));
  const projectedTokens = usedTokens + outputTokens + reserveTokens;
  if (windowTokens <= 0) {
    return { overrun: false, projectedTokens, limitTokens: 0, overrunTokens: 0 };
  }
  return {
    overrun: projectedTokens > windowTokens,
    projectedTokens,
    limitTokens: windowTokens,
    overrunTokens: Math.max(0, projectedTokens - windowTokens),
  };
}

/** 投机触发判定入参 */
export interface SpeculationArmInput {
  /** 当前上下文用量（usage 锚定口径） */
  usedTokens: number;
  /** 压缩触发阈值 */
  thresholdTokens: number;
  /** 压缩方法顺序（设置域解析结果） */
  methods: readonly IdeCompactionMethod[];
  /** 原生压缩是否可用（缺省视为可用） */
  remoteAvailable?: boolean;
  /** 模型上下文窗口（提供时先做超窗预判） */
  contextWindowTokens?: number;
  /** 预留输出预算（token） */
  outputTokens?: number;
  /** 安全余量（token） */
  reserveTokens?: number;
}

/**
 * 投机是否应触发
 *
 * 同时满足：用量进入投机带 + 首个可用方法需要 LLM 摘要。
 *
 * @param input 用量、阈值与方法顺序
 * @returns 是否触发投机预生成
 */
export function shouldArmSpeculation(input: SpeculationArmInput): boolean {
  if (!isSpeculationArmed(input.usedTokens, input.thresholdTokens)) {
    return false;
  }
  // info 前置超窗预判：本请求已超窗时投机摘要只会加重超窗，直接放弃
  if (
    input.contextWindowTokens !== undefined &&
    countContextOverrun({
      usedTokens: input.usedTokens,
      contextWindowTokens: input.contextWindowTokens,
      ...(input.outputTokens !== undefined ? { outputTokens: input.outputTokens } : {}),
      ...(input.reserveTokens !== undefined ? { reserveTokens: input.reserveTokens } : {}),
    }).overrun
  ) {
    return false;
  }
  return (
    resolveSpeculationMethod(input.methods, {
      ...(input.remoteAvailable !== undefined
        ? { remoteAvailable: input.remoteAvailable }
        : {}),
    }) !== undefined
  );
}
