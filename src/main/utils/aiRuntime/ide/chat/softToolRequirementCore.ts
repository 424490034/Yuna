/**
 * softToolRequirementCore — 软工具需求契约与判定纯核心。
 *
 * 口径：
 * - 软需求要求模型先调用指定工具，但不预先改 tool_choice（避免破坏消息缓存）；
 * - 上层在某 id 首次激活时注入 reminder，未合规时升级为强制命名工具；
 * - 用 soft 判别字段与硬工具选择值区分。
 */

import type { ModelMessage } from 'ai';
import type { ToolChoiceValue } from './toolChoiceQueueCore';

/** 软需求检查的调用形状（与 SDK ToolCall 解耦） */
export interface SoftToolCall {
  /** 工具名 */
  name: string;
  /** 参数（可缺省） */
  arguments?: Record<string, unknown>;
}

/** 软工具需求：要求先调用 toolName，但不预先强制 tool_choice */
export interface SoftToolRequirement {
  /** 判别字段：软需求恒为 true */
  soft: true;
  /** 当前需求的稳定 id（变化时重新注入 reminder） */
  id: string;
  /** 需求要求先调用的工具名 */
  toolName: string;
  /** 逐调用合规判定（缺省 name === toolName） */
  satisfies?: (toolCall: SoftToolCall) => boolean;
  /** 调用 toolName 但不满足 satisfies 时的跳过说明 */
  unsatisfiedNotice?: (toolCall: SoftToolCall) => string;
  /** 需求激活时注入的提醒消息 */
  reminder: ModelMessage[];
}

/** 每轮工具选择指令：硬选择值或软需求 */
export type ToolChoiceDirectiveValue = ToolChoiceValue | SoftToolRequirement;

/**
 * 判定指令是否为软需求
 *
 * @param directive 工具选择指令
 * @returns 软需求时 true
 */
export function isSoftToolRequirement(
  directive: ToolChoiceDirectiveValue | undefined,
): directive is SoftToolRequirement {
  return (
    typeof directive === 'object' &&
    directive !== null &&
    (directive as SoftToolRequirement).soft === true
  );
}

/**
 * 判定单轮工具调用是否满足软需求
 *
 * @param requirement 软需求
 * @param calls 本轮工具调用
 * @returns 调用非空且每个调用都满足时 true
 */
export function satisfiesSoftToolRequirement(
  requirement: SoftToolRequirement,
  calls: readonly SoftToolCall[],
): boolean {
  if (calls.length === 0) {
    return false;
  }
  return calls.every((call) =>
    requirement.satisfies ? requirement.satisfies(call) : call.name === requirement.toolName,
  );
}
