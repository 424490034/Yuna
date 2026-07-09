/**
 * AutoPilot core/shared/types — 精简版（F41 自维护副本）。
 *
 * 原 AutoPilot src-v2/core/shared/types.ts 另含 AssertionConfig / AssertionResult
 * （依赖 ../assertion/types）、AgentLoopCallbacks / AgentLoopResult 等 engine 相关类型。
 * F41 不使用 engine / assertion / ai-client，仅 helpers.ts 需要 TaskItem 类型，
 * 故此处只保留该项，避免引入 assertion 与 ai-client 依赖链。
 *
 * 来源：AutoPilot v2 src-v2/core/shared/types.ts（TaskItem 定义，行 94-100）。
 */

/** 结构化任务项（多步任务拆分后的单步） */
export type TaskItem = {
  /** 任务描述文本 */
  text: string;
  /** 是否已完成 */
  done: boolean;
};
