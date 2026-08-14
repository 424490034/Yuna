// info SseListener — SSE 响应流监听器
// info 对接 nodeServer POST 接口，将 StreamManager 的 chunk 转发为 SSE 响应
// info 保留现有 SSE 通信路径不变（方案C 策略）

import type { ServerResponse } from 'http';
import type { StreamListener, ListenerKind, StreamChunkPayload, StreamDonePayload, StreamErrorPayload } from '../types';

// info SSE 监听器类
export class SseListener implements StreamListener {
  readonly id: string;

  // info TD2: Listener 类型 — 显式契约，替代 ID 前缀匹配
  readonly kind: ListenerKind = 'sse';

  // info HTTP 响应对象（SSE 连接）
  private res: ServerResponse;
  // info 是否存活（连接是否仍可用）
  private alive = true;

  constructor(res: ServerResponse, id: string) {
    this.res = res;
    this.id = `sse-${id}`;

    // info 设置 SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    // info 监听连接关闭，标记为 dead
    res.on('close', () => {
      this.alive = false;
    });
  }

  // info 转发 chunk 为 SSE 事件
  onChunk(payload: StreamChunkPayload): void {
    if (!this.alive) return;

    const data = JSON.stringify(payload.chunk);
    this.res.write(`data: ${data}\n\n`);
  }

  // info 流完成 — 发送 [DONE] 标记
  onDone(_payload: StreamDonePayload): void {
    if (!this.alive) return;
    this.res.write('data: [DONE]\n\n');
    this.res.end();
    this.alive = false;
  }

  // info 流暂停 — 发送 [PAUSED] 标记
  onPaused(_payload: StreamDonePayload): void {
    if (!this.alive) return;
    this.res.write('data: [PAUSED]\n\n');
    this.res.end();
    this.alive = false;
  }

  // info 流错误 — 发送错误 SSE 事件（携带结构化字段供客户端分类和重试决策）
  onError(payload: StreamErrorPayload): void {
    if (!this.alive) return;
    const errorData = JSON.stringify({
      type: 'error',
      message: payload.error.message,
      code: payload.errorCode ?? 'UNKNOWN',
      statusCode: payload.statusCode,
      retryable: payload.retryable,
      retryAfterMs: payload.retryAfterMs,
      executionId: payload.executionId,
    });
    this.res.write(`event: error\ndata: ${errorData}\n\n`);
    this.res.end();
    this.alive = false;
  }

  // info 是否存活
  isAlive(): boolean {
    return this.alive && !this.res.writableEnded;
  }
}
