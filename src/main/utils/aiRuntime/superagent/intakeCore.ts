// info Intake 摄入扇出核心：幂等 → 过滤 → 落库 → 扇出订阅工单 → 无主入队 Eval
// info 扇出与 Eval 是两条并行路径：扇出不阻止入队，入队不依赖扇出结果

/** 进入摄入层的 Trigger（已由 Source 翻译） */
export interface IntakeTrigger {
  /** 稳定 id（idsCore 派生） */
  id: string;
  /** 所属 Thread 键 */
  threadKey: string;
  /** 是否由人发送 */
  human: boolean;
  /** 是否在 Source 的监听范围内（由 SourceScope 预判） */
  listened: boolean;
  /** 事件时刻 */
  at: string;
  /** 被过滤原因码（listened=false 时应有值） */
  filterCode?: string;
}

/** 订阅某 Thread 的工单 */
export interface SubscribedTicket {
  /** 工单 id */
  id: string;
  /** 订阅的 Thread 键 */
  threadKey: string;
  /** 是否为开启状态 */
  open: boolean;
  /** 是否仅上下文订阅 */
  contextOnly: boolean;
  /** 是否被人 stop 结束 */
  endedByHuman: boolean;
}

/** 摄入依赖（由 Engine 提供实现） */
export interface IntakeDeps {
  /** 该 id 的 Trigger 是否已存在 */
  hasTrigger(id: string): boolean;
  /** 落库 Trigger */
  saveTrigger(trigger: IntakeTrigger): void;
  /** 记录处置去向 */
  saveDisposition(
    id: string,
    disposition: { fanout: string[]; context?: string[]; filtered?: string },
  ): void;
  /** 列出订阅该 Thread 的工单 */
  listSubscribed(threadKey: string): SubscribedTicket[];
  /** 向工单追加一条输入 */
  addInput(ticketId: string, triggerId: string, contextOnly: boolean): void;
  /** 将 Trigger 入队等待评估 */
  queueForEval(triggerId: string): void;
  /** 唤醒工单执行器 */
  wake(ticketId: string): void;
}

/** 摄入结果 */
export type IntakeResult = 'stored' | 'duplicate' | 'filtered';

/** 摄入返回 */
export interface IntakeOutcome {
  /** 结果 */
  result: IntakeResult;
  /** 扇出到的工单 id */
  fanout: string[];
}

/**
 * 判断某工单是否能被该 Trigger 唤醒（已结束工单的恢复三条件）。
 * @param trigger 触发
 * @param ticket 订阅工单
 * @returns 是否可投递
 */
function canReach(trigger: IntakeTrigger, ticket: SubscribedTicket): boolean {
  // info 活跃工单直接投递
  if (ticket.open) {
    return true;
  }
  // info 已结束工单：必须人发、非被人 stop、非 context-only
  const resumes = trigger.human && !ticket.endedByHuman && !ticket.contextOnly;
  return resumes;
}

/**
 * 判断该 Trigger 是否被某工单「拥有」（拥有才算已处理，无需再进 Eval）。
 * 拥有 = 人发 + 活跃且非 context-only 的订阅。
 * @param trigger 触发
 * @param subscribers 订阅工单
 * @returns 是否存在拥有者
 */
function hasOwner(trigger: IntakeTrigger, subscribers: SubscribedTicket[]): boolean {
  if (!trigger.human) {
    return false;
  }
  return subscribers.some((t) => t.open && !t.contextOnly);
}

/**
 * 摄入一条 Trigger：全流程在一个逻辑事务内（由调用方保证）。
 * @param deps 依赖
 * @param trigger 触发
 * @returns 摄入结果
 */
export function receiveTrigger(deps: IntakeDeps, trigger: IntakeTrigger): IntakeOutcome {
  // info 1. 幂等检查
  if (deps.hasTrigger(trigger.id)) {
    return { result: 'duplicate', fanout: [] };
  }

  // info 2. 过滤发生在扇出之前，但仍落库留痕
  if (!trigger.listened) {
    deps.saveTrigger(trigger);
    deps.saveDisposition(trigger.id, { fanout: [], filtered: trigger.filterCode ?? 'not_listened' });
    return { result: 'filtered', fanout: [] };
  }

  // info 3. 落库
  deps.saveTrigger(trigger);

  // info 4. 扇出给可投递的订阅工单
  const subscribers = deps.listSubscribed(trigger.threadKey);
  const reached = subscribers.filter((t) => canReach(trigger, t));
  const fanout = reached.map((t) => t.id);
  const contextOnly = reached.filter((t) => t.contextOnly).map((t) => t.id);

  for (const ticket of reached) {
    deps.addInput(ticket.id, trigger.id, ticket.contextOnly);
  }
  deps.saveDisposition(trigger.id, {
    fanout,
    ...(contextOnly.length ? { context: contextOnly } : {}),
  });

  // info 5. 无拥有者则入队 Eval（与扇出并行）
  if (!hasOwner(trigger, subscribers)) {
    deps.queueForEval(trigger.id);
  }

  // info 6. 唤醒扇出到的工单
  for (const ticketId of fanout) {
    deps.wake(ticketId);
  }

  return { result: 'stored', fanout };
}
