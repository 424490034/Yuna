// info mesh 回执与唤醒预算：等待远端回执、超时结算、限制单来源唤醒频率
import type { IrcDeliveryReceipt } from './ircBusCore';

// info 等待远端回执上限
export const MESH_RECEIPT_TIMEOUT_MS = 40_000;

// info 单来源唤醒预算
export const MESH_WAKE_BUDGET = 20;

// info 唤醒预算窗口
export const MESH_WAKE_WINDOW_MS = 10 * 60_000;

// info 待回执发送
interface PendingDelivery {
  // info 结算回调（补全 to）
  resolve(receipt: IrcDeliveryReceipt): void;
  // info 超时计时器
  timer: NodeJS.Timeout;
  // info 远端地址
  to: string;
}

// info 回执跟踪选项
export interface MeshReceiptOptions {
  // info 回执超时
  receiptTimeoutMs?: number;
  // info 唤醒预算
  wakeBudget?: number;
  // info 唤醒窗口
  wakeWindowMs?: number;
  // info 时钟
  now?(): number;
}

// info 回执与唤醒预算跟踪
export class MeshReceiptTracker {
  // info 回执超时
  readonly receiptTimeoutMs: number;
  // info 唤醒预算
  readonly wakeBudget: number;
  // info 唤醒窗口
  readonly wakeWindowMs: number;
  // info 时钟
  private readonly now: () => number;
  // info 待回执发送（id -> 记录）
  private readonly pending = new Map<string, PendingDelivery>();
  // info 每个来源实例的唤醒时间戳
  private readonly wakes = new Map<number, number[]>();

  constructor(options?: MeshReceiptOptions) {
    this.receiptTimeoutMs = options?.receiptTimeoutMs ?? MESH_RECEIPT_TIMEOUT_MS;
    this.wakeBudget = options?.wakeBudget ?? MESH_WAKE_BUDGET;
    this.wakeWindowMs = options?.wakeWindowMs ?? MESH_WAKE_WINDOW_MS;
    this.now = options?.now ?? Date.now;
  }

  // info 登记一次待回执发送
  track(id: string, address: string): Promise<IrcDeliveryReceipt> {
    return new Promise<IrcDeliveryReceipt>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          resolve({ to: address, outcome: 'failed', error: '投递未确认（超时）。' });
        }
      }, this.receiptTimeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (receipt) => resolve({ ...receipt, to: address }),
        timer,
        to: address,
      });
    });
  }

  // info 结算一条待回执
  resolve(id: string, receipt: IrcDeliveryReceipt): boolean {
    const pending = this.pending.get(id);
    if (!pending) {
      return false;
    }
    this.pending.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(receipt);
    return true;
  }

  // info 连接关闭时结算全部待回执
  failAll(error: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve({ to: pending.to, outcome: 'failed', error });
    }
    this.pending.clear();
  }

  // info 记账一次来源实例的唤醒，超出预算拒绝
  spendWake(pid: number): boolean {
    const at = this.now();
    const recent = (this.wakes.get(pid) ?? []).filter((stamp) => at - stamp < this.wakeWindowMs);
    if (recent.length >= this.wakeBudget) {
      this.wakes.set(pid, recent);
      return false;
    }
    recent.push(at);
    this.wakes.set(pid, recent);
    return true;
  }
}
