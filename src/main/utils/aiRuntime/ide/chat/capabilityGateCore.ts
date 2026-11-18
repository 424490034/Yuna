/**
 * 能力工具（外置浏览器 browser / 桌面控制 computer）审批门纯核心：
 * 一级权限规则（deny 拒绝 > ask 询问 > allow 放行）→ 二级默认闸门（always 档放行，其余逐次询问）。
 * 工具名集合单一真源（isCapabilityGateToolName），无 IO / 无事件，便于单测。
 */

import type {
  ApprovalToolCall,
  InteractionSafetySettings,
} from './toolPermissionRuleEngine';
import {
  hasMatchingAskRule,
  resolveEffectiveToolPermissionRules,
  resolveToolPermissionFromRules,
} from './toolPermissionRuleEngine';

/** 能力工具名集合：桌面控制与外置浏览器 */
const CAPABILITY_GATE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'computer',
  'browser',
]);

/** 能力工具默认闸门动作：pass 放行 / ask 逐次询问 */
export type CapabilityToolGateAction = 'pass' | 'ask';

/** 工具门决策结果：pass 放行 / ask 走交互审批 / reject 直接拒绝（规则 deny） */
export interface ToolGateDecision {
  action: 'pass' | 'ask' | 'reject';
  /** reject/ask 时的提示文案 */
  reason?: string;
}

/** 能力工具审批门判定入参 */
export interface CapabilityToolGateInput {
  /** 安全设置快照（含实时规则读取器） */
  safety: InteractionSafetySettings;
  /** 能力工具名（computer / browser） */
  toolName: string;
  /** 工具调用形状（规则匹配用，须携带真实调用入参以支持 ruleContent 内容级命中） */
  call: ApprovalToolCall;
}

/** 是否能力工具名（桌面控制 / 外置浏览器） */
export function isCapabilityGateToolName(toolName: string): boolean {
  return CAPABILITY_GATE_TOOL_NAMES.has(toolName);
}

/**
 * 能力工具（桌面 / 浏览器）默认闸门动作：
 * always 档（总是执行）放行；rules 与 ask_every_time 档逐次询问。
 */
export function resolveCapabilityToolGateAction(
  safety: Pick<InteractionSafetySettings, 'shellPermissionMode'>,
  toolName: string,
): CapabilityToolGateAction {
  if (!isCapabilityGateToolName(toolName)) {
    return 'pass';
  }
  // info 电脑控制默认 always-ask：只有显式 allow 规则可放行，不随 shell 放行策略静默执行
  if (toolName === 'computer') {
    return 'ask';
  }
  return safety.shellPermissionMode === 'always' ? 'pass' : 'ask';
}

/**
 * 能力工具（桌面 / 浏览器）审批门决策（纯函数）：
 * 一级权限规则（deny 拒绝 > ask 询问 > allow 放行）→ 二级默认闸门（always 档放行，其余逐次询问）。
 * 规则取实时读取器结果，审批卡「始终允许」写入后当轮即生效。
 */
export function resolveCapabilityToolGateDecision(
  input: CapabilityToolGateInput,
): ToolGateDecision {
  const { safety, toolName, call } = input;
  const rules = resolveEffectiveToolPermissionRules(safety);
  const permission = resolveToolPermissionFromRules(call, rules, {
    avoidPermissionPrompts: safety.shouldAvoidPermissionPrompts,
  });
  if (permission === 'deny') {
    return { action: 'reject', reason: '工具调用被权限规则拒绝。' };
  }
  if (permission === 'allow') {
    return { action: 'pass' };
  }
  // info ask 规则优先于默认闸门与 always 档：命中 ask 时强制审批
  if (hasMatchingAskRule(call, rules)) {
    return { action: 'ask', reason: `用户未批准此次操作（${toolName}）。` };
  }
  if (resolveCapabilityToolGateAction(safety, toolName) === 'pass') {
    return { action: 'pass' };
  }
  return {
    action: 'ask',
    reason: `用户未批准此次${toolName === 'computer' ? '桌面' : '浏览器'}操作。`,
  };
}
