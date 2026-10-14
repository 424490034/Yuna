// info ACP 权限路由器：pending 队列 + epoch 防误答 + 30 分钟超时扫描 + cancelAll
// info 可恢复设计：listPending 供切回会话重建挂起卡片；权限到达由调用方 bumpActivity（不计空闲）

import type { PendingPermission } from '../../../shared/types/codeCliAcp';

// info 权限超时（ms）
const PERMISSION_TIMEOUT_MS = 30 * 60 * 1000;
// info 超时扫描周期（ms）
const TIMEOUT_SCAN_INTERVAL_MS = 60_000;

// info 内部挂起条目：公开数据 + 应答回调
interface PendingEntry {
  // info 公开数据（含 epoch）
  data: PendingPermission;
  // info 应答回调（optionId 或 null=取消）
  respond: (optionId: string | null) => void;
}

// info 创建权限路由器
export function createPermissionRouter(
  // info 挂起列表变化回调（推送渲染层 + 会话标记）
  onPendingChange: (threadId: string, list: PendingPermission[]) => void,
  // info 可注入当前时间（测试 fake）
  now: () => number = () => Date.now(),
): {
  enqueue: (threadId: string, req: { toolCallId: string; kind: string; subject?: string; options: PendingPermission['options'] }, respond: (optionId: string | null) => void) => void;
  listPending: (threadId: string) => PendingPermission[];
  confirm: (threadId: string, toolCallId: string, optionId: string, epoch: number) => boolean;
  cancelAll: (threadId: string) => void;
  startTimeoutScanner: () => void;
} {
  // info 挂起表：threadId → 有序条目
  const pending = new Map<string, PendingEntry[]>();
  // info epoch 单调计数（全局）
  let epochCounter = 0;
  // info 超时扫描定时器（单例）
  let scanner: NodeJS.Timeout | null = null;

  // info 通知变化（深拷贝公开数据，防外部改动内部状态）
  function notify(threadId: string): void {
    const list = (pending.get(threadId) ?? []).map((e) => ({ ...e.data }));
    onPendingChange(threadId, list);
  }

  // info 移除条目并应答
  function removeAndRespond(threadId: string, toolCallId: string, optionId: string | null): void {
    const list = pending.get(threadId);
    if (!list) {
      return;
    }
    const idx = list.findIndex((e) => e.data.toolCallId === toolCallId);
    if (idx < 0) {
      return;
    }
    const [entry] = list.splice(idx, 1);
    entry?.respond(optionId);
    if (list.length === 0) {
      pending.delete(threadId);
    } else {
      pending.set(threadId, list);
    }
    notify(threadId);
  }

  // info 超时扫描：到期条目自动 reject_once（做完整，不留半成品）
  function scanTimeout(): void {
    const current = now();
    for (const threadId of [...pending.keys()]) {
      const list = pending.get(threadId) ?? [];
      for (const entry of [...list]) {
        if (current - entry.data.createdAt >= PERMISSION_TIMEOUT_MS) {
          const rejectOpt = entry.data.options.find((o) => o.kind === 'reject_once') ?? entry.data.options.find((o) => o.kind === 'reject_always');
          removeAndRespond(threadId, entry.data.toolCallId, rejectOpt?.optionId ?? null);
        }
      }
    }
  }

  return {
    // info 入队：同 toolCallId 已挂起时自动取消旧请求（新请求优先）
    enqueue: (threadId, req, respond) => {
      const list = pending.get(threadId) ?? [];
      const dupIdx = list.findIndex((e) => e.data.toolCallId === req.toolCallId);
      if (dupIdx >= 0) {
        const [dup] = list.splice(dupIdx, 1);
        dup?.respond(null);
      }
      epochCounter += 1;
      list.push({
        data: {
          toolCallId: req.toolCallId,
          kind: req.kind,
          subject: req.subject,
          options: req.options,
          createdAt: now(),
          epoch: epochCounter,
        },
        respond,
      });
      pending.set(threadId, list);
      notify(threadId);
    },
    // info 拉取挂起列表（切回会话恢复卡片）
    listPending: (threadId) =>
      (pending.get(threadId) ?? []).map((e) => ({ ...e.data })),
    // info 应答：epoch 校验不匹配直接丢弃（防过期请求误答），匹配则 resolve 并移除
    confirm: (threadId, toolCallId, optionId, epoch) => {
      const entry = (pending.get(threadId) ?? []).find((e) => e.data.toolCallId === toolCallId);
      if (!entry || entry.data.epoch !== epoch) {
        return false;
      }
      removeAndRespond(threadId, toolCallId, optionId);
      return true;
    },
    // info 全部取消（stop/kill 时调用）
    cancelAll: (threadId) => {
      const list = pending.get(threadId);
      if (!list) {
        return;
      }
      pending.delete(threadId);
      for (const entry of list) {
        entry.respond(null);
      }
      notify(threadId);
    },
    // info 启动超时扫描（60s tick 单例）
    startTimeoutScanner: () => {
      if (scanner) {
        return;
      }
      scanner = setInterval(scanTimeout, TIMEOUT_SCAN_INTERVAL_MS);
      // info 不阻塞进程退出
      scanner.unref?.();
    },
  };
}
