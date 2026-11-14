/**
 * shell 复合命令分段规则裁决纯核心。
 * 单段命令沿用整条规则匹配（既有语义不变）；复合命令按段聚合：
 * deny 优先且压过 prompt，字面量 && 链仅当每段都显式 allow 时放行，
 * 其余情况回落到默认闸门。无法拆分或不可证明的复合行绝不放宽。
 */

import { analyzeShellCommand } from './shellSegmentCore';
import {
  hasMatchingAskRule,
  resolveToolPermissionFromRules,
  type AgentToolPermissionRule,
  type ApprovalToolCall,
  type ResolvedToolPermission,
} from './toolPermissionRuleEngine';

/** 分段裁决选项 */
export interface ShellRuleAdjudicationOptions {
  /** 无交互场景：ask 降级为 deny */
  avoidPermissionPrompts?: boolean;
}

/** 判定调用是否为 shell 命令形态（取 command 字段） */
function readShellCommand(call: ApprovalToolCall): string {
  const raw = call.arguments.command;
  return typeof raw === 'string' ? raw : '';
}

/**
 * 判定 shell 调用是否存在 ask 规则（整条或复合命令任一段命中）。
 * 供审批门在默认闸门之前强制询问，避免段级 ask 被三档策略吞掉。
 */
export function hasShellAskRule(
  call: ApprovalToolCall,
  rules: AgentToolPermissionRule[] | undefined,
): boolean {
  const command = readShellCommand(call);
  if (!command) return hasMatchingAskRule(call, rules);
  const analysis = analyzeShellCommand(command);
  if (!analysis.compound) return hasMatchingAskRule(call, rules);
  if (hasMatchingAskRule(call, rules)) return true;
  return analysis.segments.some((segment) =>
    hasMatchingAskRule(
      { name: call.name, arguments: { ...call.arguments, command: segment.text } },
      rules,
    ),
  );
}

/**
 * 解析 shell 工具的规则权限：
 * - 非复合命令：直接走既有整条匹配；
 * - 复合命令：整条 deny 先返回；随后逐段 deny > ask > allow 聚合，
 *   allow 只在可安全判定的字面量 && 链且每段均 allow 时成立。
 */
export function resolveShellPermissionFromRules(
  call: ApprovalToolCall,
  rules: AgentToolPermissionRule[] | undefined,
  options?: ShellRuleAdjudicationOptions,
): ResolvedToolPermission {
  const command = readShellCommand(call);
  if (!command) {
    return resolveToolPermissionFromRules(call, rules, options);
  }
  const analysis = analyzeShellCommand(command);
  if (!analysis.compound) {
    return resolveToolPermissionFromRules(call, rules, options);
  }

  // info 整条命令命中 deny 时最高优先（deny 压 prompt）
  const whole = resolveToolPermissionFromRules(call, rules, options);
  if (whole === 'deny') return 'deny';

  let hasAsk = hasMatchingAskRule(call, rules);
  let everySegmentAllowed = analysis.literalChain && analysis.segments.length > 0;
  for (const segment of analysis.segments) {
    const segmentCall: ApprovalToolCall = {
      name: call.name,
      arguments: { ...call.arguments, command: segment.text },
    };
    const segmentPermission = resolveToolPermissionFromRules(segmentCall, rules, options);
    if (segmentPermission === 'deny') return 'deny';
    if (segmentPermission !== 'allow') everySegmentAllowed = false;
    if (hasMatchingAskRule(segmentCall, rules)) hasAsk = true;
  }

  // info 仅可证明的字面量 && 链、且每段都显式 allow 才自动放行
  if (everySegmentAllowed) return 'allow';
  // info ask 规则（整条或任一段）按无交互语义降级
  if (hasAsk) return options?.avoidPermissionPrompts ? 'deny' : 'delegate';
  return 'delegate';
}
