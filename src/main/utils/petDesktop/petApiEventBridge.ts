/**
 * petApiEventBridge — 主进程 → 桌宠渲染层的事件桥（对外 API 驱动执行）。
 *
 * 主进程不直接持有动画/气泡/LLM 能力：对外 API 收到请求后经本桥推送事件，
 * 渲染层执行并把结果按 requestId 回执；本桥维护回执登记与超时。
 */

/** 事件类型（渲染层按此分派） */
export type PetApiEventType = 'say' | 'whisper' | 'bubble-clear' | 'anim' | 'sleep' | 'wake';

/** 推送负载 */
export interface PetApiEventPayload {
  /** 实例 id */
  petId: string;
  /** 事件类型 */
  type: PetApiEventType;
  /** 请求 id（需要回执时携带） */
  requestId?: string;
  /** 业务参数（各类型自定义） */
  [key: string]: unknown;
}

/** 回执负载 */
export interface PetApiReplyPayload {
  /** 请求 id */
  requestId: string;
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 业务结果 */
  [key: string]: unknown;
}

/** 主进程 → 渲染层事件通道 */
export const PET_API_EVENT_CHANNEL = 'pet-api:event';

/** 渲染层 → 主进程回执通道 */
export const PET_API_REPLY_CHANNEL = 'pet-api:reply';

/** 回执等待项 */
interface PendingReply {
  /** 完成器 */
  resolve: (payload: PetApiReplyPayload) => void;
  /** 超时定时器 */
  timer: ReturnType<typeof setTimeout>;
}

/** requestId → 等待项 */
const pendingReplies = new Map<string, PendingReply>();

/** 事件发送器（由桌宠窗口模块注入，避免与窗口创建形成循环依赖） */
type PetApiEventSender = (petId: string, payload: PetApiEventPayload) => void;

/** 当前事件发送器（未注入时事件丢弃并立即回执失败） */
let sender: PetApiEventSender | null = null;

/** 注册事件发送器 */
export function setPetApiEventSender(next: PetApiEventSender | null): void {
  sender = next;
}

/** 生成请求 id */
const createRequestId = (): string =>
  `petapi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * 单向推送事件（不需要回执）
 * @param payload 推送负载
 * @returns 是否成功交给渲染层
 */
export function emitPetApiEvent(payload: PetApiEventPayload): boolean {
  if (!sender) {
    return false;
  }
  sender(payload.petId, payload);
  return true;
}

/**
 * 推送事件并等待渲染层回执
 * @param payload 推送负载（requestId 由本函数生成并覆盖）
 * @param timeoutMs 等待上限（毫秒）
 * @returns 渲染层回执；未注入发送器或超时返回失败
 */
export function requestPetApiReply(
  payload: PetApiEventPayload,
  timeoutMs: number,
): Promise<PetApiReplyPayload> {
  /** 请求 id */
  const requestId = createRequestId();
  if (!sender) {
    return Promise.resolve({ requestId, ok: false, error: 'bridge-unavailable' });
  }
  return new Promise((resolve) => {
    /** 超时定时器 */
    const timer = setTimeout(() => {
      pendingReplies.delete(requestId);
      resolve({ requestId, ok: false, error: 'timeout' });
    }, Math.max(1, Math.trunc(timeoutMs)));
    pendingReplies.set(requestId, { resolve, timer });
    sender?.(payload.petId, { ...payload, requestId });
  });
}

/**
 * 处理渲染层回执（由 IPC 订阅方调用）
 * @param payload 回执负载
 */
export function handlePetApiReply(payload: PetApiReplyPayload): void {
  /** 等待项 */
  const entry = pendingReplies.get(payload.requestId);
  if (!entry) {
    return;
  }
  pendingReplies.delete(payload.requestId);
  clearTimeout(entry.timer);
  entry.resolve(payload);
}

/** 清空回执登记（单测隔离用；挂起项立即以失败收口） */
export function resetPetApiReplies(): void {
  for (const [requestId, entry] of pendingReplies) {
    clearTimeout(entry.timer);
    entry.resolve({ requestId, ok: false, error: 'reset' });
  }
  pendingReplies.clear();
  sender = null;
}
