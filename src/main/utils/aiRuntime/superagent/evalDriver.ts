// info 评估驱动装配：把落库的 pending Trigger 拉起为评估批次，分流 explicit/inferred
// info 由 passes 心跳驱动 pass()；assessment effect handler 负责 orchestrator 模型轮
// info 幂等：建评估前按 Thread 检查活跃评估，处理过的 Trigger 置 evaluating/filtered

import { createGate, type GateResult, type GateScope, type GateSettings, type GateTrigger } from './gateCore';
import { createEvaluation, type EvalBatch } from './evalEngine';
import type { Evaluation } from './evalCore';
import type { SuperAgentDomainStore } from './domainStore';
import type { SuperAgentStore, TriggerRecord } from './storeCore';

/** 评估驱动依赖 */
export interface EvalDriverDeps {
  /** 基础存储（Trigger 读写） */
  base: Pick<SuperAgentStore, 'getTrigger' | 'listAllTriggers' | 'markDisposition'>;
  /** 领域存储（评估读写） */
  store: SuperAgentDomainStore;
  /** 策略配置（每轮重算） */
  settings(): GateSettings;
  /** 当前策略版本 */
  policyVersion(): string;
  /** 评估超时时长 */
  evalTimeoutMs(): number;
  /** 当前时刻 */
  now(): string;
  /** 评估创建回调（宿主据此入队 assessment effect） */
  onEvaluation(evaluation: Evaluation): void;
}

/** 一轮拾取结果 */
export interface EvalPassResult {
  /** 本轮创建的评估数 */
  created: number;
}

/**
 * 把落库 Trigger 归一为 gate 入参（寻址方式从载荷推导）。
 * @param trigger 落库记录
 * @returns gate 入参
 */
function gateTriggerOf(trigger: TriggerRecord): GateTrigger {
  const payload = safeParse(trigger.payload);
  return {
    source: trigger.source,
    // info 落库 actor 是平文本 id；gate 需要 {source, id} 形状
    actor: { source: trigger.source, id: trigger.actor },
    human: trigger.human,
    // info 首页/私聊入口按 direct 寻址；渠道载荷带 mention 标记时按 mention
    ...(payload.replyToAgent === true || trigger.source === 'ide'
      ? { addressed: 'direct' as const }
      : payload.mentioned === true
        ? { addressed: 'mention' as const }
        : {}),
    meta: payload,
  };
}

/**
 * 安全解析载荷 JSON。
 * @param payload 序列化载荷
 * @returns 对象；损坏返回空
 */
function safeParse(payload: string): Record<string, unknown> {
  try {
    const value = JSON.parse(payload) as unknown;
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * 构造评估驱动器。
 * @param deps 驱动依赖
 * @returns 驱动器（pass 为一轮拾取）
 */
export function createEvalDriver(deps: EvalDriverDeps): { pass(): EvalPassResult } {
  /**
   * 最小接收范围：有来源实例即在监听；渠道与首页默认接收全部消息（observed）。
   * info Source 契约化（design/25）落地后由各 Source 提供 scope，此处为首期等价简化。
   * @param trigger gate 入参
   * @returns 接收范围
   */
  const scopeOf = (trigger: GateTrigger): GateScope => ({
    listened: Boolean(deps.settings().sources[trigger.source]),
    observed: true,
  });

  /** gate 闭包（策略每轮重算，scope 解析固定） */
  let gateSettings: GateSettings | undefined;
  let gateFn: ReturnType<typeof createGate> | undefined;

  /**
   * 判断某 Trigger 是否已被活跃评估覆盖。
   * info 评估被决定/超时清理后，evaluating 标记的 Trigger 自动恢复拾取。
   * @param triggerId Trigger id
   * @returns 是否已覆盖
   */
  const covered = (triggerId: string): boolean =>
    deps.store.listEvals().some((evaluation) => evaluation.triggerIds.includes(triggerId));

  /**
   * 判断某 Trigger 是否已有归属决定（重复拾取会重复建单，必须以此收敛）。
   * @param threadKey Thread 键
   * @param triggerId Trigger id
   * @returns 是否已决定
   */
  const decided = (threadKey: string, triggerId: string): boolean =>
    deps.store
      .listDecisionsByThread(threadKey)
      .some((decision) => decision.triggerIds.includes(triggerId));

  /**
   * 是否可拾取：pending，或评估已清理但标记残留的 evaluating（且尚无归属决定）。
   * @param trigger 落库记录
   * @returns 是否可拾取
   */
  const pickable = (trigger: TriggerRecord): boolean =>
    (trigger.disposition === 'pending' ||
      (trigger.disposition === 'evaluating' && !covered(trigger.id))) &&
    !decided(trigger.threadKey, trigger.id);

  return {
    /**
     * 拾取一轮 pending Trigger：gate → 同 Thread 合批建评估 → 通知宿主。
     * @returns 一轮结果
     */
    pass(): EvalPassResult {
      gateSettings = deps.settings();
      gateFn = createGate(gateSettings, scopeOf);

      /** 按 Thread 分组的待评批次 */
      const byThread = new Map<string, TriggerRecord[]>();
      for (const trigger of deps.base.listAllTriggers()) {
        if (!pickable(trigger)) {
          continue;
        }
        const bucket = byThread.get(trigger.threadKey) ?? [];
        bucket.push(trigger);
        byThread.set(trigger.threadKey, bucket);
      }

      /** 建评估计数 */
      let created = 0;
      for (const [threadKey, triggers] of byThread) {
        // info 同 Thread 已有活跃评估时不重复建：后续 Trigger 等结算后下一轮再合批
        if (deps.store.getEvalByThread(threadKey)) {
          continue;
        }
        /** gate 通过的候选（按到达顺序） */
        const candidates: Array<{ trigger: TriggerRecord; gate: GateResult }> = [];
        for (const trigger of triggers) {
          const gate = gateFn(gateTriggerOf(trigger), { participating: false });
          if (gate.admissible) {
            candidates.push({ trigger, gate });
          } else {
            // info 拒绝的 Trigger 留 filtered 痕迹（filterCode 记原因），不再进入评估
            deps.base.markDisposition(trigger.id, 'filtered', gate.reason);
          }
        }
        if (candidates.length === 0) {
          continue;
        }
        /** 合批：强度取最强，来源取最强那条 */
        const primary =
          candidates.find((item) => item.gate.strength === 'explicit') ?? candidates[0];
        const batch: EvalBatch = {
          triggerIds: candidates.map((item) => item.trigger.id),
          strength: primary.gate.strength as 'explicit' | 'inferred',
          primaryTriggerId: primary.trigger.id,
          actor: { source: primary.trigger.source, id: primary.trigger.actor },
          basis: primary.gate.basis as EvalBatch['basis'],
        };
        const evaluation = createEvaluation({
          threadKey,
          batch,
          policyVersion: deps.policyVersion(),
          timeoutMs: deps.evalTimeoutMs(),
          now: deps.now(),
          actor: batch.actor,
        });
        deps.store.upsertEval(evaluation);
        // info 批次内 Trigger 标记为评估中，下一轮不再拾取
        for (const item of candidates) {
          deps.base.markDisposition(item.trigger.id, 'evaluating');
        }
        created += 1;
        deps.onEvaluation(evaluation);
      }
      return { created };
    },
  };
}