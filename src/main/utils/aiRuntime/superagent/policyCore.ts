// info Policy 版本化：受影响配置的稳定 hash + 变更对活工单的影响分析
// info 版本变化时「通知不吊销」：只告诉执行器规则变了，让它自己收尾
// info 纯函数：不读写存储

import { keyOf } from './idsCore';
import type { Strength } from './ticketCore';

/** Policy 修订号（结构性变更时递增，参与 hash 计算） */
export const POLICY_REVISION = 'mandate-v1';

/** 规则定义 */
export interface PolicyRule {
  /** 规则 id */
  id: string;
  /** 可读名 */
  name: string;
  /** 是否启用 */
  enabled: boolean;
  /** 给模型的判定指令 */
  instruction: string;
}

/** 版本化所需的最小配置面 */
export interface PolicyVersionInput {
  /** 规则集（顺序敏感：同集合不同顺序也算同版本，故内部排序） */
  rules: PolicyRule[];
  /** 接受模式三档 */
  acceptMode: 'off' | 'observe' | 'auto';
  /** 各 Source 策略分片（白名单 / 准入表 / 机器人名单） */
  sources: Record<string, unknown>;
}

/** 工单对策略变更的影响描述 */
export interface PolicyEffect {
  /** 其获批所依据的规则变化 */
  rules?: Array<{ id: string; name: string; change: 'changed' | 'disabled'; instruction?: string }>;
  /** 推断授权失效（接受模式离开 auto） */
  proactive?: false;
  /** 请求者已不再有权发起工作 */
  requesterAllowed?: false;
  /** 请求者 */
  requester?: { source: string; id: string };
}

/** 参与影响分析的工单最小面 */
export interface PolicyTicketView {
  /** 工单 id */
  id: string;
  /** 授权强度 */
  strength: Strength;
  /** 授权依据里的规则 id 列表 */
  rules?: string[];
  /** 请求者 */
  actor: { source: string; id: string };
  /** 是否已结束（已结束的工单不参与影响分析） */
  ended?: unknown;
  /** 是否仍在运行（用于「存在运行中工作」判定） */
  running?: boolean;
}

/** 稳定序列化：对象键排序，避免插入顺序影响 hash */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

/**
 * 计算策略版本 hash。
 * info 只覆盖影响授权的配置：规则集、接受模式、各 Source 分片。
 * info 执行环境（模型 / 并发 / 目录 / 暂停 / 轮询间隔）变化不影响既有决定，故不参与。
 * @param input 配置
 * @returns 版本号
 */
export function policyVersion(input: PolicyVersionInput): string {
  // info 规则按 id 排序，保证「同集合不同顺序」得到同版本
  const rules = [...input.rules]
    .map((rule) => ({ id: rule.id, name: rule.name, enabled: rule.enabled, instruction: rule.instruction }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return keyOf(
    POLICY_REVISION,
    stableStringify({
      rules,
      mode: input.acceptMode,
      sources: input.sources,
    }),
  );
}

/**
 * 判断某请求者是否仍在白名单内。
 * @param sources 各 Source 策略分片
 * @param actor 请求者
 * @returns 是否仍被允许
 */
function stillAllowed(sources: PolicyVersionInput['sources'], actor: { source: string; id: string }): boolean {
  const part = sources[actor.source] as { allowed?: Array<{ id: string }> } | undefined;
  return (part?.allowed ?? []).some((entry) => entry.id.toLowerCase() === actor.id.toLowerCase());
}

/**
 * 分析策略变更对每张活工单的影响。
 * info 已结束工单不参与（其授权已随结束归档）。
 * @param tickets 工单视图列表
 * @param before 变更前配置
 * @param after 变更后配置
 * @returns 工单 id → 影响描述（无影响的工单不出现在结果里）
 */
export function policyEffects(
  tickets: readonly PolicyTicketView[],
  before: PolicyVersionInput,
  after: PolicyVersionInput,
): Map<string, PolicyEffect> {
  const effects = new Map<string, PolicyEffect>();

  for (const ticket of tickets) {
    if (ticket.ended) {
      continue;
    }
    /** 该工单适用的规则变化 */
    const ruleChanges: NonNullable<PolicyEffect['rules']> = [];
    for (const ruleId of ticket.rules ?? []) {
      const was = before.rules.find((rule) => rule.id === ruleId);
      const now = after.rules.find((rule) => rule.id === ruleId);
      if (!now?.enabled) {
        // info 规则被删除或停用：只有原本启用过才算「失效」
        if (was?.enabled) {
          ruleChanges.push({ id: ruleId, name: was.name, change: 'disabled' });
        }
        continue;
      }
      if (JSON.stringify(was) !== JSON.stringify(now)) {
        ruleChanges.push({ id: ruleId, name: now.name, change: 'changed', instruction: now.instruction });
      }
    }

    const effect: PolicyEffect = ruleChanges.length ? { rules: ruleChanges } : {};

    // info 请求者失去白名单资格 → 授权不再成立
    if (stillAllowed(before.sources, ticket.actor) && !stillAllowed(after.sources, ticket.actor)) {
      effect.requesterAllowed = false;
      effect.requester = ticket.actor;
    } else if (ticket.strength === 'inferred' && before.acceptMode === 'auto' && after.acceptMode !== 'auto') {
      // info 接受模式离开 auto：推断授权不再成立（明确授权不受影响）
      effect.proactive = false;
    }

    if (Object.keys(effect).length > 0) {
      effects.set(ticket.id, effect);
    }
  }

  return effects;
}

/**
 * 判断某工单授权在当前配置下是否仍成立（恢复前重新校验用）。
 * @param ticket 工单视图
 * @param policy 当前配置
 * @returns 是否仍成立
 */
export function mandateHolds(ticket: PolicyTicketView, policy: PolicyVersionInput): boolean {
  if (!stillAllowed(policy.sources, ticket.actor)) {
    return false;
  }
  // info 所依据的规则必须全部仍启用
  const allRulesEnabled = (ticket.rules ?? []).every((id) =>
    policy.rules.some((rule) => rule.enabled && rule.id === id),
  );
  if (!allRulesEnabled) {
    return false;
  }
  // info 推断授权要求接受模式仍为 auto
  if (ticket.strength === 'inferred' && policy.acceptMode !== 'auto') {
    return false;
  }
  return true;
}
