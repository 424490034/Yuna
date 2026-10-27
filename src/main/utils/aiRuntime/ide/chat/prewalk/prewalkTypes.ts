/**
 * 轮次前置检查点管线类型
 *
 * 语义：轮次发送基线就绪后、首个模型请求前执行的可配置预处理管线；
 * 每步骤产出检查点落库，失败跳过不阻断主轮；同线程同时仅一个 prewalk 任务。
 */
import type { ModelMessage } from 'ai';
import type { ContextEntry } from '../contextEntries/types';

/** 步骤状态：ok 通过 / warn 通过但有发现 / failed 执行失败 */
export type PrewalkStepStatus = 'ok' | 'warn' | 'failed';

/** 步骤发现问题 */
export interface PrewalkIssue {
  /** 问题码（如 over-budget / content-mismatch） */
  code: string;
  /** 人类可读说明 */
  message: string;
}

/** 步骤执行产出（步骤内返回；步骤抛错由管线承接为 failed） */
export interface PrewalkStepOutcome {
  status: 'ok' | 'warn';
  issues: PrewalkIssue[];
  metrics?: Record<string, number>;
}

/** 步骤上下文（轮次发送基线快照，供核验函数消费） */
export interface PrewalkStepContext {
  threadId: string;
  modelId: string;
  vendorId: string;
  /** 条目账本（发送基线初始化形态） */
  entries: readonly ContextEntry[];
  /** 发送基线消息（缓存断点前） */
  sendMessages: readonly ModelMessage[];
  /** 系统提示文本（缓存形态的字符串投影） */
  systemText: string;
  contextWindowTokens: number;
  /** 输出上限（未配置时为 undefined，压缩触发线内部按缺省预留处理） */
  maxOutputTokens: number | undefined;
}

/** 步骤定义 */
export interface PrewalkStepDefinition {
  id: string;
  name: string;
  run: (context: PrewalkStepContext) => Promise<PrewalkStepOutcome>;
}

/** 单步检查点（落库形态） */
export interface PrewalkStepCheckpoint {
  id: string;
  name: string;
  status: PrewalkStepStatus;
  durationMs: number;
  issues: PrewalkIssue[];
  error?: string;
  metrics?: Record<string, number>;
}

/** 单次运行检查点（落库形态，按线程覆盖写） */
export interface PrewalkRunCheckpoint {
  threadId: string;
  modelId: string;
  startedAt: number;
  finishedAt: number;
  steps: PrewalkStepCheckpoint[];
}

/** 管线配置（设置域 agent.turnPrewalk） */
export interface TurnPrewalkConfig {
  enabled: boolean;
  steps: string[];
  stepTimeoutMs: number;
}
