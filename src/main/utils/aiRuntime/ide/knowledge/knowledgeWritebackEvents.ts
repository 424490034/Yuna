/**
 * knowledgeWritebackEvents — 知识回写状态事件轻量分发
 *
 * 回写服务不直接依赖主对话模块：通过 sink 注册回调向渲染层推送状态更新事件，
 * 由对话装配侧在启动时注入实际推送实现（IPC/窗口事件）。
 */

// info 回写状态事件载荷（只含状态摘要，不含知识正文与凭据）
export interface KnowledgeWritebackEventPayload {
  /** 会话线程 ID */
  threadId: string;
  /** 来源助手消息 ID */
  assistantMessageId: string;
  /** 关联任务 ID（候选审核时可缺省） */
  jobId?: string;
  /** 事件类型 */
  kind: 'job' | 'candidate';
}

// info 事件接收回调
export type KnowledgeWritebackEventSink = (payload: KnowledgeWritebackEventPayload) => void;

// info 当前进程注册的 sink（仅一个）
let eventSink: KnowledgeWritebackEventSink | null = null;

/**
 * 注册回写事件接收器（由主对话装配侧注入）
 * @param sink 回调；传 null 清除
 */
export function setKnowledgeWritebackEventSink(sink: KnowledgeWritebackEventSink | null): void {
  eventSink = sink;
}

/**
 * 推送回写状态事件（无 sink 时静默忽略）
 * @param payload 事件载荷
 */
export function emitKnowledgeWritebackEvent(payload: KnowledgeWritebackEventPayload): void {
  if (!eventSink) {
    return;
  }
  try {
    eventSink(payload);
  } catch {
    // info 事件推送失败不影响任务状态
  }
}
