/**
 * subagentBudgetCore — 子代理步数软预算纯核心
 * 1. 软预算通知：接近硬上限时向每步请求尾部注入收尾引导，提醒模型输出最终报告，
 *    防止硬截断把产出拦腰截断（硬上限保持 maxToolRounds 不变，用户设置语义不被突破）
 * 2. 不限制（Infinity）与过短预算禁用软预算（无收尾空间或无上限可逼近）
 */

import type { ModelMessage } from 'ai';

/** 子代理单次任务墙钟硬上限（毫秒；30 分钟） */
export const SUBAGENT_WALL_CLOCK_LIMIT_MS = 30 * 60 * 1000;

/** 子代理单次任务总工具步硬上限（跨轮累计；防失控探索） */
export const SUBAGENT_TOTAL_STEP_LIMIT = 120;

/** 步数软预算（通知起点 + 硬上限） */
export interface SubagentStepBudget {
  /** 首个注入收尾通知的已完成 step 数（steps.length 达到该值即开始注入） */
  noticeFromStep: number;
  /** 硬上限（等于解析后的 maxToolRounds，本轮 stopWhen 语义不变） */
  hardStopAt: number;
}

/** 收尾通知注入起点比例（默认 80%：预留 20% 步数给模型收尾输出） */
const BUDGET_NOTICE_RATIO = 0.8;

/**
 * 解析子代理步数软预算
 * - 非有限正数（不限制）或小于 2：禁用（返回 null，prepareStep 不注入）
 * - 通知起点 = floor(硬上限 × 0.8)，且必须严格小于硬上限（至少留 1 步收尾）
 * @param maxSteps 解析后的工具步数上限（resolveAgentMaxStepsFromRaw 产物）
 */
export function resolveSubagentStepBudget(maxSteps: number): SubagentStepBudget | null {
  if (!Number.isFinite(maxSteps) || maxSteps <= 0) {
    return null;
  }
  const hardStopAt = Math.floor(maxSteps);
  if (hardStopAt < 2) {
    return null;
  }
  const noticeFromStep = Math.max(1, Math.floor(hardStopAt * BUDGET_NOTICE_RATIO));
  if (noticeFromStep >= hardStopAt) {
    return null;
  }
  return { noticeFromStep, hardStopAt };
}

/**
 * 判定当前 step 是否应注入收尾通知
 * @param completedSteps 已完成的 step 数（prepareStep 的 steps.length）
 * @param budget 软预算（null 视为禁用恒不注入）
 */
export function shouldInjectSubagentBudgetNotice(
  completedSteps: number,
  budget: SubagentStepBudget | null,
): boolean {
  if (!budget) {
    return false;
  }
  return completedSteps >= budget.noticeFromStep && completedSteps < budget.hardStopAt;
}

/**
 * 构造收尾引导通知文案（中文，短句直给，模型可一次读明白）
 * @param completedSteps 已完成 step 数（写入文案供模型感知余量）
 * @param budget 软预算
 */
export function buildSubagentBudgetNotice(
  completedSteps: number,
  budget: SubagentStepBudget,
): string {
  return (
    `[预算通知] 本任务已执行 ${completedSteps} 个工具步（上限 ${budget.hardStopAt}）。` +
    '请立即收尾：完成当前操作后直接输出最终结果摘要，不要发起新的探索或大范围操作。'
  );
}

/**
 * 构造最后一步强制收尾指令：禁用工具，要求输出 partial 报告
 * @param completedSteps 已完成 step 数
 * @param budget 软预算
 * @returns 强制收尾文本
 */
export function buildSubagentFinalStepInstruction(
  completedSteps: number,
  budget: SubagentStepBudget,
): string {
  return (
    `[步数耗尽] 本任务已执行 ${completedSteps} 个工具步（上限 ${budget.hardStopAt}），工具已禁用。` +
    '不能再发起任何工具调用；请仅基于已完成的工作输出最终报告：结论、已核实的关键路径/证据、未核实项与建议下一步。' +
    '最后一行必须输出 `[status: partial]`。'
  );
}

/**
 * 判定当前请求是否应强制收尾（最后一步禁用工具逼出文本）
 * @param completedSteps 已完成 step 数（跨轮累计）
 * @param budget 软预算
 * @returns 到达最后一步返回 true
 */
export function shouldForceSubagentFinalStep(
  completedSteps: number,
  budget: SubagentStepBudget | null,
): boolean {
  if (!budget) {
    return false;
  }
  return completedSteps >= budget.hardStopAt - 1;
}

/** prepareStep 入参（AI SDK prepareStep 签名的最小子集） */
interface BudgetPrepareStepParams {
  messages: ModelMessage[];
  steps?: readonly unknown[];
}

/** prepareStep 返回（messages 覆盖 + 最后一步禁用工具） */
interface BudgetPrepareStepResult {
  messages?: ModelMessage[];
  /** 空数组表示本步禁用全部工具（逼出纯文本报告） */
  activeTools?: never[];
  /** 强制模型直接输出文本 */
  toolChoice?: 'none';
}

/**
 * 构造子代理软预算 prepareStep 函数：
 * - 预算禁用时返回 undefined（调用方条件展开，不挂 prepareStep）
 * - 达到通知起点后每步请求尾部追加收尾通知（每步重复注入保证存在，
 *   因 prepareStep 修改不落对话历史，仅注入当步请求）
 * - 到达最后一步时禁用工具并注入强制收尾指令，保证硬上限前产出报告
 * - 可选 priorSteps 供给跨轮已消耗步数（yield 恢复续跑后预算延续累计，
 *   纯等待轮不计入，由调用方账本保证）
 * @param maxSteps 解析后的工具步数上限
 * @param options 跨轮累计选项（priorSteps：已完成轮的消耗步数供给器）
 */
export function buildSubagentBudgetPrepareStep(
  maxSteps: number,
  options?: { priorSteps?: () => number },
): ((params: BudgetPrepareStepParams) => BudgetPrepareStepResult | undefined) | undefined {
  const budget = resolveSubagentStepBudget(maxSteps);
  if (!budget) {
    return undefined;
  }
  return ({ messages, steps }) => {
    // info 通知判定按累计消耗步数（跨轮延续；未供 priorSteps 时与单轮语义一致）
    const priorSteps = options?.priorSteps?.() ?? 0;
    const completedSteps =
      priorSteps + (Array.isArray(steps) ? steps.length : 0);
    // info 最后一步：禁用工具并强制输出报告（优先于普通收尾提醒）
    if (shouldForceSubagentFinalStep(completedSteps, budget)) {
      return {
        messages: [
          ...messages,
          {
            role: 'user',
            content: buildSubagentFinalStepInstruction(completedSteps, budget),
          },
        ],
        activeTools: [],
        toolChoice: 'none',
      };
    }
    if (!shouldInjectSubagentBudgetNotice(completedSteps, budget)) {
      return undefined;
    }
    // info copy-on-write：末尾追加 user 角色收尾通知，原消息数组不变
    return {
      messages: [
        ...messages,
        { role: 'user', content: buildSubagentBudgetNotice(completedSteps, budget) },
      ],
    };
  };
}

/** 跨轮步预算只读快照 */
export interface SubagentRoundBudgetSnapshot {
  /** 已消耗步数（跨轮累计；纯等待轮不计） */
  consumedSteps: number;
  /** yield 待决中（轮末产出等待调用方取回） */
  yieldPending: boolean;
  /** 已发生的 yield 恢复续跑轮数 */
  yieldResumedRounds: number;
}

/** 跨轮步预算账本（yield 待决暂停计数：纯等待轮不计步，恢复后继续累计） */
export interface SubagentCrossRoundBudget {
  /** 记录一轮实际执行的步数（yield 待决期间不计入，纯等待轮不计步） */
  recordRound(completedSteps: number): void;
  /** 当前累计消耗步数 */
  consumedSteps(): number;
  /** 进入 yield 待决（轮末产出等待调用方取回） */
  beginYieldPending(): void;
  /** 结束 yield 待决（恢复执行） */
  endYieldPending(): void;
  /** yield 恢复续跑许可（硬上限内占用一个名额；超限返回 false，防无限 yield 循环） */
  tryResumeAfterYield(): boolean;
  /** 导出只读快照 */
  snapshot(): SubagentRoundBudgetSnapshot;
}

/**
 * 创建子代理跨轮步预算账本
 * @param maxYieldResumedRounds yield 恢复续跑轮数硬上限（防无限 yield 循环）
 */
export function createSubagentCrossRoundBudget(
  maxYieldResumedRounds: number,
): SubagentCrossRoundBudget {
  let consumed = 0;
  let yieldPending = false;
  let resumedRounds = 0;
  return {
    recordRound(completedSteps) {
      // info 待决期间的记录直接忽略：等待调用方取回产出的纯等待轮不消耗预算
      if (yieldPending || !Number.isFinite(completedSteps) || completedSteps <= 0) {
        return;
      }
      consumed += Math.floor(completedSteps);
    },
    consumedSteps: () => consumed,
    beginYieldPending: () => {
      yieldPending = true;
    },
    endYieldPending: () => {
      yieldPending = false;
    },
    tryResumeAfterYield() {
      if (resumedRounds >= Math.max(0, Math.floor(maxYieldResumedRounds))) {
        return false;
      }
      resumedRounds += 1;
      return true;
    },
    snapshot: () => ({
      consumedSteps: consumed,
      yieldPending,
      yieldResumedRounds: resumedRounds,
    }),
  };
}
