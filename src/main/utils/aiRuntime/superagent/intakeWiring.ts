// info Intake 真实装配：把订阅注册表与存储接到 receiveTrigger 的依赖面
// info 铁律：扇出只看订阅、不看发送者，也不产生任何权限

import type { IntakeDeps, SubscribedTicket } from './intakeCore';
import type { SubscriptionRegistry } from './subscriptionRegistry';

/** 工单状态快照（由工单仓储提供；本层只读） */
export interface TicketStateSnapshot {
  /** 工单 id */
  id: string;
  /** 是否仍开启 */
  open: boolean;
  /** 是否被人 stop 结束 */
  endedByHuman: boolean;
}

/** 装配依赖 */
export interface IntakeWiring {
  /** 订阅注册表 */
  registry: SubscriptionRegistry;
  /** 读取工单状态（不存在返回 undefined） */
  readTicketState: (ticketId: string) => TicketStateSnapshot | undefined;
  /** 判断 Trigger 是否已存在 */
  hasTrigger: (id: string) => boolean;
  /** 落库 Trigger（可选：由调用方把 Trigger 内容写入存储） */
  saveTrigger?: IntakeDeps['saveTrigger'];
  /** 记录处置去向 */
  saveDisposition: IntakeDeps['saveDisposition'];
  /** 向工单追加输入 */
  addInput: IntakeDeps['addInput'];
  /** 入队评估 */
  queueForEval: IntakeDeps['queueForEval'];
  /** 唤醒工单 */
  wake: IntakeDeps['wake'];
}

/**
 * 构造 receiveTrigger 的依赖：订阅表直接映射为 SubscribedTicket 列表。
 *
 * `contextOnly` 取订阅自身的 context 标记；`own` 不影响可否投递（只影响能否恢复与跟进）。
 * 工单仓储查不到的订阅视为脏数据（工单已删或数据不一致），不参与扇出，避免向不存在的工单投递。
 * @param wiring 装配入参
 * @returns 可直接传给 receiveTrigger 的依赖
 */
export function createIntakeDeps(wiring: IntakeWiring): IntakeDeps {
  return {
    hasTrigger: wiring.hasTrigger,
    saveTrigger: wiring.saveTrigger ?? (() => undefined),
    saveDisposition: wiring.saveDisposition,
    listSubscribed(threadKey: string): SubscribedTicket[] {
      // info 扇出目标 = 该 Thread 的全部订阅工单；不检查发送者、不做授权判定
      const result: SubscribedTicket[] = [];
      for (const sub of wiring.registry.subscribersOf(threadKey)) {
        const state = wiring.readTicketState(sub.ticketId);
        // info 工单不存在时不投递（否则会按「已结束可恢复」错误唤醒幽灵工单）
        if (!state) {
          continue;
        }
        result.push({
          id: sub.ticketId,
          threadKey: sub.threadKey,
          open: state.open,
          contextOnly: sub.context,
          endedByHuman: state.endedByHuman,
        });
      }
      return result;
    },
    addInput: wiring.addInput,
    queueForEval: wiring.queueForEval,
    wake: wiring.wake,
  };
}
