/**
 * 回退宿主桥接
 *
 * 目的：工具层（ideChatService）不直接依赖存储层 RPC，通过注册回调执行落盘回退，
 * 避免 chatRpc ↔ ideChatService 静态循环依赖。
 */

/** 回退请求 */
export interface RewindRequest {
  /** 线程 id */
  threadId: string;
  /** 目标消息 entry id */
  targetMessageId: string;
}

/** 回退结果 */
export interface RewindResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 可读报告 */
  report?: string;
}

/** 已注册执行器 */
let rewindHandler: ((request: RewindRequest) => Promise<RewindResult>) | null = null;

/**
 * 注册回退执行器（存储层在 RPC 入口接入）
 *
 * @param handler 执行器
 */
export function registerRewindHandler(
  handler: (request: RewindRequest) => Promise<RewindResult>,
): void {
  rewindHandler = handler;
}

/**
 * 请求执行回退
 *
 * @param request 回退请求
 * @returns 回退结果
 */
export async function requestRewind(request: RewindRequest): Promise<RewindResult> {
  if (!rewindHandler) {
    return { ok: false, error: 'rewind-unavailable' };
  }
  return rewindHandler(request);
}
