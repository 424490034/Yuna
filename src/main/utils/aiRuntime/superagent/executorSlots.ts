// info WorkerSlots：worker 槽位分配，人的消息可用「额外一槽」
// info 槽位在启动/唤醒的同步阶段就预约，避免两次启动抢最后一个槽
// info 交接给人时立即释放，避免「等人」的工单占满上限

import { Later } from './effectsCore';

/** 预约来源 */
export type SlotReservation = 'launch' | 'wake' | 'person';

/** 槽位管理器 */
export interface WorkerSlots {
  /** 当前占用槽位总数（在跑 + 已预约） */
  used(): number;
  /** 还能并发几个 launch（扣掉在跑与唤醒预约） */
  launches(): number;
  /** 预约一个启动槽位；无空闲槽抛 Later */
  reserve(ticketId: string, by: SlotReservation): void;
  /** 释放某工单的预约槽位 */
  free(ticketId: string): void;
  /** 某工单是否持有预约 */
  has(ticketId: string): boolean;
}

/** 槽位管理器依赖 */
export interface WorkerSlotsDeps {
  /** 当前持有槽位的工单 id（其 worker 轮次在跑，或后台作业未结束） */
  running: () => string[];
  /** 并发上限 */
  max: () => number;
}

/**
 * 创建槽位管理器。
 * @param deps 依赖
 * @returns 槽位管理器
 */
export function createWorkerSlots(deps: WorkerSlotsDeps): WorkerSlots {
  /** 已预约的工单 → 预约来源 */
  const starting = new Map<string, SlotReservation>();

  /** 已占用槽位总数 */
  const used = (): number => new Set([...deps.running(), ...starting.keys()]).size;

  return {
    used,

    launches(): number {
      // info 唤醒预约与在跑工单都占槽；launch 只能用剩下的
      const wakes = [...starting].flatMap(([ticketId, by]) => (by === 'launch' ? [] : [ticketId]));
      return deps.max() - new Set([...deps.running(), ...wakes]).size;
    },

    reserve(ticketId: string, by: SlotReservation): void {
      // info 幂等：同一工单重复预约不重复占槽
      if (starting.has(ticketId)) {
        return;
      }
      // info 人的消息可用额外一槽，保证新工作永远不会把人自己挡住
      const extra = by === 'person' ? 1 : 0;
      if (used() >= deps.max() + extra) {
        throw new Later('No worker slot is free');
      }
      starting.set(ticketId, by);
    },

    free(ticketId: string): void {
      starting.delete(ticketId);
    },

    has(ticketId: string): boolean {
      return starting.has(ticketId);
    },
  };
}
