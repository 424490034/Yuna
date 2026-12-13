/**
 * 无头轮次策略注册表（进程内、线程级）。
 *
 * 仅无 UI 渠道显式设置；IDE/终端/壁纸/Edge 未设置时轮次行为完全不变。
 */

import type { ToolSet } from 'ai';
import type { HeadlessToolGate } from '../../../aiRuntime/core/types';
import type { OutputSchemaMode } from './headlessOutputSchemaCore';

/** 无头轮次策略 */
export interface HeadlessTurnPolicy {
  /** 工具执行前的无头权限门（透传到轮次工具集外层） */
  headlessToolGate?: HeadlessToolGate;
  /** 系统提示词覆盖（非空时替换 IDE 基座提示） */
  systemPromptOverride?: string;
  /** 渠道专属工具集，仅本轮无头执行时注入 */
  channelTools?: ToolSet;
  /** 跳过 goal / 通用自动续跑 */
  suppressAutoContinuation?: boolean;
  /** 历史窗口轮数（仅影响本轮送入模型的历史；0=不带历史轮，缺省不限） */
  historyRounds?: number;
  /** 输出结构约束 schema（存在时由调用方渲染进系统提示） */
  outputSchema?: Record<string, unknown>;
  /** 输出 schema 校验模式（缺省 strict） */
  schemaMode?: OutputSchemaMode;
}

/** 线程策略表（threadId → 策略快照） */
const headlessTurnPolicies = new Map<string, HeadlessTurnPolicy>();

/**
 * 设置线程无头策略（浅拷贝隔离调用方后续修改）
 * @param threadId 线程 id（空白值忽略）
 * @param policy 策略
 */
export function setHeadlessTurnPolicy(threadId: string, policy: HeadlessTurnPolicy): void {
  const key = threadId.trim();
  if (!key) {
    return;
  }
  headlessTurnPolicies.set(key, { ...policy });
}

/**
 * 读取线程无头策略
 * @param threadId 线程 id
 * @returns 策略（未设置返回 undefined）
 */
export function getHeadlessTurnPolicy(threadId: string): HeadlessTurnPolicy | undefined {
  return headlessTurnPolicies.get(threadId.trim());
}

/**
 * 清除线程无头策略
 * @param threadId 线程 id
 */
export function clearHeadlessTurnPolicy(threadId: string): void {
  headlessTurnPolicies.delete(threadId.trim());
}
