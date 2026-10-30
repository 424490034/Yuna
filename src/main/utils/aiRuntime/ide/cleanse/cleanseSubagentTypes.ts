/**
 * cleanse 子代理派发桥最小契约类型
 * 从 ideChatService TaskCreate 工具形态收敛的最小结构（避免整链类型依赖）
 */

/** TaskCreate 工具最小契约（execute 入参与 AI SDK 工具一致） */
export interface TaskCreateLike {
  execute: (
    input: { prompt: string; context?: string; subagentType?: string },
    options: { toolCallId: string },
  ) => Promise<string>;
}
