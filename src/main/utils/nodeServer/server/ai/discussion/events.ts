// info 语音讨论 SSE 事件端点（/ai/discussion/events，GET；EventSource 只支持 GET）
// info 首帧推 snapshot：带 sessionId query 回该会话真实快照，无参/会话不存在回 state null；之后经 discussionEventBus 推增量事件
import type { Request, Response } from 'express';
import type { DiscussionEvent, DiscussionSnapshot } from '../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from './discussionEventBus';
import { discussionSessionCore } from './discussionSessionCore';

/** 首帧快照帧（会话不存在或未携带 sessionId 时 state 为 null） */
type SnapshotFrame = {
  /** 事件类型 */
  type: 'snapshot';
  /** 会话快照（无会话时 null） */
  state: DiscussionSnapshot | null;
  /** 归属会话 id（渲染层据此丢弃旧连接迟到的旧快照） */
  sessionId: string;
};

// info SSE 端点 handler：写响应头 → 按 query.sessionId 推首帧快照 → 订阅事件总线 → 断开时退订
export default async function discussionEventsHandler(requestData: {
  requestBody: Request;
  responseBody: Response;
}): Promise<void> {
  const { requestBody: req, responseBody: res } = requestData;

  // info 设置 SSE 响应头（禁用缓存，保持长连接）
  res.set('Content-Type', 'text/event-stream');
  res.set('Cache-Control', 'no-cache');
  res.set('Connection', 'keep-alive');
  res.flushHeaders();

  // info 首帧快照：query.sessionId 命中活跃会话回真实快照；无参/会话不存在回 null（保持骨架期语义）
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
  let state: DiscussionSnapshot | null = null;
  if (sessionId) {
    try {
      state = discussionSessionCore.getSnapshot(sessionId);
    } catch {
      state = null;
    }
  }
  const snapshotFrame: SnapshotFrame = { type: 'snapshot', state, sessionId: state?.sessionId ?? sessionId };
  res.write(`data: ${JSON.stringify(snapshotFrame)}\n\n`);

  // info 订阅会话事件总线逐事件写出；带归属 sessionId 且非本订阅会话的事件丢弃（多窗口按会话过滤），无归属放行兼容旧路径；已断开的连接不再写
  const unsubscribe = discussionEventBus.subscribe((evt: DiscussionEvent) => {
    if (sessionId && typeof evt.sessionId === 'string' && evt.sessionId !== sessionId) {
      return;
    }
    if (res.writableEnded) {
      return;
    }
    res.write(`data: ${JSON.stringify(evt)}\n\n`);
  });

  // info 客户端断开时退订并结束响应（防订阅泄漏）
  req.on('close', () => {
    unsubscribe();
    if (!res.writableEnded) {
      res.end();
    }
  });
}
