// info 页面级原生弹窗（alert / confirm / prompt）监听与有界队列：
// info - 每个 Page 只注册一次 dialog 监听，弹窗先入有界队列
// info - dialog 动作可即时消费队列，或在超时内等待下一次弹窗（兼容"先调用再触发"）
// info - 其它动作不吞弹窗，只通过 raceActionWithDialog 提前返回提示，弹窗仍留给 dialog 处理
// info - 队列满或长时间无人消费时自动 dismiss，避免页面被弹窗永久冻结

import type { Dialog, Page } from "playwright-core";

/** dialog 应答参数 */
export type DialogAnswerOptions = { accept: boolean; promptText?: string; timeoutMs: number };

/** dialog 应答结果 */
export type DialogOutcome = { type: string; message: string; accepted: boolean; promptText?: string; fromQueue: boolean };

/** 弹窗挂起提示（非 dialog 动作遇到弹窗时提前返回的信息） */
export type DialogPendingInfo = { pending: true; type: string; message: string; queueLength: number };

/** 队列上限：超出后自动 dismiss 最早弹窗 */
const MAX_QUEUED_DIALOGS = 5;

/** 入队弹窗兜底存活时间：无人消费则自动 dismiss，避免页面永久冻结 */
const QUEUED_DIALOG_TTL_MS = 30_000;

/** 等待下一个弹窗的挂起者 */
type DialogWaiter = { resolve: (dialog: Dialog) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };

/** 队列中的弹窗条目 */
type QueuedDialog = { dialog: Dialog; timer: ReturnType<typeof setTimeout> };

/** 页面级弹窗中枢 */
type PageDialogHub = {
  queue: QueuedDialog[]; waiters: DialogWaiter[]; pendingListeners: Set<(info: DialogPendingInfo) => void>;
  handler: (dialog: Dialog) => void; dispose: () => void;
};

/** 页面 → 弹窗中枢（WeakMap 随 page 回收，避免泄漏） */
const hubs = new WeakMap<Page, PageDialogHub>();

/** 读取弹窗类型与文案 */
function readDialogInfo(dialog: Dialog): { type: string; message: string } {
  return { type: dialog.type(), message: dialog.message() };
}
/** 让定时器不阻塞进程退出（Node 环境存在 unref） */
function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  (timer as unknown as { unref?: () => void }).unref?.();
}

/** 自动 dismiss 弹窗（失败仅告警，不抛出） */
async function autoDismissDialog(dialog: Dialog, reason: string): Promise<void> {
  try {
    await dialog.dismiss();
  } catch (error) {
    console.warn(`[playwrightTool] 自动 dismiss 弹窗失败（${reason}）：`, error);
  }
}

/** 通知正在等待的动作：有新弹窗进入队列 */
function notifyPending(hub: PageDialogHub, info: DialogPendingInfo): void {
  for (const listener of hub.pendingListeners) {
    try {
      listener(info);
    } catch (error) {
      console.warn("[playwrightTool] 弹窗挂起通知失败：", error);
    }
  }
}

/** 处理 dialog 事件：优先交给等待者，否则入队并在超限时自动 dismiss 最早弹窗 */
function handleDialog(hub: PageDialogHub, dialog: Dialog): void {
  const waiter = hub.waiters.shift();
  if (waiter) {
    clearTimeout(waiter.timer);
    waiter.resolve(dialog);
    return;
  }
  const entry: QueuedDialog = {
    dialog,
    timer: setTimeout(() => {
      const index = hub.queue.indexOf(entry);
      if (index >= 0) {
        hub.queue.splice(index, 1);
      }
      void autoDismissDialog(dialog, "长时间无人处理");
    }, QUEUED_DIALOG_TTL_MS),
  };
  unrefTimer(entry.timer);
  hub.queue.push(entry);
  while (hub.queue.length > MAX_QUEUED_DIALOGS) {
    const evicted = hub.queue.shift();
    if (!evicted) {
      break;
    }
    clearTimeout(evicted.timer);
    const info = readDialogInfo(evicted.dialog);
    console.warn(
      `[playwrightTool] dialog 队列已满（上限 ${MAX_QUEUED_DIALOGS}），` +
        `已自动 dismiss 最早弹窗：${info.type} ${info.message}`,
    );
    void autoDismissDialog(evicted.dialog, "队列已满");
  }
  notifyPending(hub, { pending: true, ...readDialogInfo(dialog), queueLength: hub.queue.length });
}

/** 销毁页面中枢：移除监听、清理定时器并拒绝未完成的等待者 */
function disposeHub(page: Page, hub: PageDialogHub): void {
  hubs.delete(page);
  page.off("dialog", hub.handler);
  for (const entry of hub.queue.splice(0)) {
    clearTimeout(entry.timer);
  }
  for (const waiter of hub.waiters.splice(0)) {
    clearTimeout(waiter.timer);
    waiter.reject(new Error("页面已关闭，无法继续等待弹窗。"));
  }
  hub.pendingListeners.clear();
}

/** 获取（或惰性创建）页面弹窗中枢；页面不支持事件接口时返回 null */
export function ensurePageDialogHub(page: Page): PageDialogHub | null {
  const existing = hubs.get(page);
  if (existing) {
    return existing;
  }
  if (typeof page.on !== "function" || typeof page.off !== "function") {
    return null;
  }
  const hub: PageDialogHub = {
    queue: [],
    waiters: [],
    pendingListeners: new Set(),
    handler: (dialog: Dialog): void => handleDialog(hub, dialog),
    dispose: (): void => disposeHub(page, hub),
  };
  page.on("dialog", hub.handler);
  if (typeof page.once === "function") {
    page.once("close", hub.dispose);
  }
  hubs.set(page, hub);
  return hub;
}

/** 在超时内等待下一个弹窗；超时后移除挂起者并抛错 */
function waitForDialog(hub: PageDialogHub, timeoutMs: number): Promise<Dialog> {
  return new Promise<Dialog>((resolve, reject) => {
    const waiter: DialogWaiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        const index = hub.waiters.indexOf(waiter);
        if (index >= 0) {
          hub.waiters.splice(index, 1);
        }
        const message = `等待页面弹窗超时（${timeoutMs}ms）：队列中没有待处理弹窗，也没有捕获到新打开的 dialog。请先触发弹窗（例如 click）再调用 dialog，或增大 timeout_ms。`;
        reject(new Error(message));
      }, timeoutMs),
    };
    unrefTimer(waiter.timer);
    hub.waiters.push(waiter);
  });
}

/** 按参数应答弹窗并组装结果；应答失败时兜底 dismiss，避免弹窗残留冻结页面 */
async function answerDialog(dialog: Dialog, options: DialogAnswerOptions, fromQueue: boolean): Promise<DialogOutcome> {
  const { type, message } = readDialogInfo(dialog);
  try {
    if (options.accept) {
      await dialog.accept(options.promptText);
    } else {
      await dialog.dismiss();
    }
  } catch (error) {
    await dialog.dismiss().catch(() => undefined);
    throw error instanceof Error ? error : new Error(String(error));
  }
  return {
    type,
    message,
    accepted: options.accept,
    promptText: options.accept ? options.promptText : undefined,
    fromQueue,
  };
}

/** 消费队列中的弹窗；队列为空时在 timeoutMs 内等待下一次弹窗 */
export async function takeQueuedDialog(page: Page, options: DialogAnswerOptions): Promise<DialogOutcome> {
  const hub = ensurePageDialogHub(page);
  if (!hub) {
    throw new Error("当前页面不支持 dialog 监听（缺少事件接口），无法处理原生弹窗。");
  }
  const entry = hub.queue.shift();
  if (entry) {
    clearTimeout(entry.timer);
    return await answerDialog(entry.dialog, options, true);
  }
  const dialog = await waitForDialog(hub, options.timeoutMs);
  return await answerDialog(dialog, options, false);
}

/** 判断值是否为弹窗挂起提示 */
export function isDialogPendingInfo(value: unknown): value is DialogPendingInfo {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (value as DialogPendingInfo).pending === true;
}

/** 查看队首弹窗（不消费）；其它动作入口用它快速让出，避免被页面弹窗阻塞 */
export function peekQueuedDialog(page: Page): DialogPendingInfo | null {
  const hub = hubs.get(page);
  if (!hub || hub.queue.length === 0) {
    return null;
  }
  return { pending: true, ...readDialogInfo(hub.queue[0].dialog), queueLength: hub.queue.length };
}

/** 让动作与「弹窗入队」赛跑：弹窗先到则提前返回提示，弹窗仍留在队列等待 dialog 动作 */
export async function raceActionWithDialog<T>(page: Page, action: Promise<T>): Promise<T | DialogPendingInfo> {
  const hub = ensurePageDialogHub(page);
  if (!hub) {
    return await action;
  }
  // info 调用前已有挂起弹窗：页面脚本处于暂停状态，立即让出并指名弹窗，不等待动作超时
  const queued = peekQueuedDialog(page);
  if (queued) {
    action.catch(() => undefined);
    return queued;
  }
  return await new Promise<T | DialogPendingInfo>((resolve, reject) => {
    let settled = false;
    /** 收到新弹窗时提前返回挂起提示 */
    const onPending = (info: DialogPendingInfo): void => {
      if (!settled) {
        settled = true;
        hub.pendingListeners.delete(onPending);
        resolve(info);
      }
    };
    hub.pendingListeners.add(onPending);
    action.then(
      (value) => {
        if (!settled) {
          settled = true;
          hub.pendingListeners.delete(onPending);
          resolve(value);
        }
      },
      (error: unknown) => {
        if (!settled) {
          settled = true;
          hub.pendingListeners.delete(onPending);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      },
    );
  });
}
