/**
 * schedulerGate — 自主任务无头工具门
 *
 * 一期日报为纯只读场景：不开放任何工具调用，模型只能基于注入数据输出正文。
 */

import type { HeadlessToolGate } from '../../../aiRuntime/core/types';

/** 创建调度器工具门（全部拒绝） */
export function createSchedulerHeadlessGate(): HeadlessToolGate {
  return async (toolName) => ({
    proceed: false,
    rejectionMessage: `自主任务为只读场景，不开放工具调用（${toolName}）。`,
  });
}
