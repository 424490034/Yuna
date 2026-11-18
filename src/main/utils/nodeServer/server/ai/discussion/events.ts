// info 语音讨论 SSE 事件端点（/ai/discussion/events，GET；EventSource 只支持 GET）
// info 首帧推 snapshot（本任务骨架 state 为 null，会话核心接入后回真实快照），之后经 discussionEventBus 推增量事件
import type { Request, Response } from 'express';
import type { DiscussionEvent } from '../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from './discussionEventBus';

// info SSE 端点 handler：写响应头 → 推首帧快照 → 订阅事件总线 → 断开时退订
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

  // info 首帧推快照（骨架期 state 为 null；会话核心任务接入后回真实快照）
  const snapshotFrame: { type: 'snapshot'; state: null } = { type: 'snapshot', state: null };
  res.write(`data: ${JSON.stringify(snapshotFrame)}\n\n`);

  // info 订阅会话事件总线逐事件写出；已断开的连接不再写
  const unsubscribe = discussionEventBus.subscribe((evt: DiscussionEvent) => {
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
