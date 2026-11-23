/** 本地 TTS 连续 PCM 流（/ide/voice/pcm-stream，GET SSE） */

import type { Request, Response } from 'express';
import type { PcmStreamFrame } from '../../../../../shared/ide/pcmStream';
import { subscribePcmStream } from '../../../aiRuntime/ide/voice/pcmStreamHub';

/** 心跳间隔 */
const HEARTBEAT_MS = 15_000;

/** 写入一帧 SSE 数据；返回 false 表示响应缓冲已满 */
function writeFrame(res: Response, frame: PcmStreamFrame): boolean {
  if (res.writableEnded) {
    return true;
  }
  return res.write(`data: ${JSON.stringify(frame)}\n\n`);
}

/** 等待响应缓冲排空 */
function waitDrain(res: Response): Promise<void> {
  if (res.writableEnded) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    // info 连接提前关闭时同样解除等待，避免上游永久挂起
    const done = (): void => {
      res.off('drain', done);
      res.off('close', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
  });
}

/** PCM 流事件处理器 */
export default async function voicePcmStreamHandler(requestData: {
  requestBody: Request;
  responseBody: Response;
}): Promise<void> {
  const { requestBody: req, responseBody: res } = requestData;
  res.set('Content-Type', 'text/event-stream');
  res.set('Cache-Control', 'no-cache');
  res.set('Connection', 'keep-alive');
  res.flushHeaders();

  const unsubscribe = subscribePcmStream({
    write: (frame) => writeFrame(res, frame),
    drained: () => waitDrain(res),
    close: () => {
      if (!res.writableEnded) {
        res.end();
      }
    },
  });
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, HEARTBEAT_MS);
  (heartbeat as { unref?: () => void }).unref?.();

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    if (!res.writableEnded) {
      res.end();
    }
  });
}
