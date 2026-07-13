// info Feature 类型定义 — Agent 循环钩子 + Token 统计类型
// info  src/main/ai/runtime/aiSdk/loop/index.ts
// info F14 升级：从 5 钩子扩展到 7 钩子（onStart, prepareStep, onStepFinish, onToolExecutionStart, onToolExecutionEnd, onFinish, onError）

import type { PrepareStepFunction, StepResult, ToolSet } from 'ai';

// info 错误上下文 — 传递给 onError 钩子
export interface ErrorContext {
  error: Error;
}

// info 工具执行开始事件 — 匹配 AI SDK v7 的 experimental_onToolExecutionStart
export interface ToolExecutionStartEvent {
  // info 工具调用 ID
  callId: string;
  // info 工具名称
  toolName: string;
  // info 工具输入参数
  input: unknown;
  // info 当前消息列表
  messages: unknown[];
}

// info 工具执行结束事件 — 扩展自 ToolExecutionStartEvent，增加耗时和输出
export type ToolExecutionEndEvent = ToolExecutionStartEvent & {
  // info 工具 execute 的挂钟耗时（毫秒）
  durationMs: number;
  // info 工具输出或错误
  toolOutput:
    | { type: 'tool-result'; output: unknown }
    | { type: 'tool-error'; error: unknown };
};

// info Token 使用统计
export interface TokenUsage {
  // info 输入 Token 数
  inputTokens: number;
  // info 输出 Token 数
  outputTokens: number;
  // info 缓存 Token 数
  cachedTokens: number;
  // info 推理 Token 数
  reasoningTokens: number;
  // info 总 Token 数
  totalTokens: number;
}

// info Agent 循环钩子
// info 多个 Feature 的同名钩子由 HooksRunner 合并为确定性链
// info 对齐 cherry-studio AgentLoopHooks 接口
export interface AgentLoopHooks {
  // info 循环开始前调用
  onStart?: () => Promise<void> | void;

  // info 透传给 AI SDK prepareStep — 每步调用前准备消息和选项
  prepareStep?: PrepareStepFunction;

  // info 每步完成后调用 — 可收集 Token 统计
  onStepFinish?: (step: StepResult<ToolSet>) => Promise<void> | void;

  // info 工具执行开始回调
  onToolExecutionStart?: (
    event: ToolExecutionStartEvent,
  ) => Promise<void> | void;

  // info 工具执行结束回调 — durationMs 不含钩子延迟
  onToolExecutionEnd?: (event: ToolExecutionEndEvent) => Promise<void> | void;

  // info 循环全部完成后调用 — 可通过闭包读取 onStepFinish 累积的状态
  onFinish?: () => Promise<void> | void;

  // info 错误处理 — 返回 'retry' 重试、'abort' 终止，默认 'abort'
  onError?: (
    ctx: ErrorContext,
  ) => Promise<'retry' | 'abort'> | 'retry' | 'abort';
}
