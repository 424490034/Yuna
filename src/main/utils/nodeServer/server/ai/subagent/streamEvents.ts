// info SSE 流式事件端点
// info 用于实时推送子 Agent 执行过程中的 streamEvent 到前端
import type { Request, Response } from 'express';

// info 内部订阅者 Map：partId -> Set<回调函数>
const streamSubscribers = new Map<string, Set<(event: unknown) => void>>();

// info 订阅指定 partId 的流事件
// info 返回取消订阅函数
export function subscribeStreamEvents(
  partId: string,
  callback: (event: unknown) => void,
): () => void {
  if (!streamSubscribers.has(partId)) {
    streamSubscribers.set(partId, new Set());
  }
  streamSubscribers.get(partId)!.add(callback);

  return () => {
    const subscribers = streamSubscribers.get(partId);
    if (subscribers) {
      subscribers.delete(callback);
      if (subscribers.size === 0) {
        streamSubscribers.delete(partId);
      }
    }
  };
}

// info 发布流事件到指定 partId 的所有订阅者
export function publishStreamEvent(partId: string, event: unknown): void {
  const subscribers = streamSubscribers.get(partId);
  if (subscribers) {
    for (const callback of subscribers) {
      try {
        callback(event);
      } catch {
        // info 单个订阅者异常不影响其他订阅者
      }
    }
  }
}

// info SSE 端点 handler
// info 接收 requestData 中的 partId，建立 SSE 连接推送实时事件
export default async function handler(requestData: {
  requestBody: Request;
  responseBody: Response;
}): Promise<void> {
  const { requestBody: req, responseBody: res } = requestData;

  // info 从请求体中提取 partId
  const partId = req.body?.partId as string | undefined;

  if (!partId) {
    res.status(400).json({ code: 'INVALID_PARAM', message: '缺少 partId 参数' });
    return;
  }

  // info 设置 SSE 响应头
  res.set('Content-Type', 'text/event-stream');
  res.set('Cache-Control', 'no-cache');
  res.set('Connection', 'keep-alive');
  res.flushHeaders();

  // info 发送初始连接确认事件
  res.write(`data: ${JSON.stringify({ type: 'connected', partId })}\n\n`);

  // info 订阅 partId 的流事件
  const unsubscribe = subscribeStreamEvents(partId, (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  // info 监听客户端断开连接
  req.on('close', () => {
    unsubscribe();
    if (!res.writableEnded) {
      res.end();
    }
  });
}