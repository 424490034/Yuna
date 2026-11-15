/**
 * 协作 guest 事件流（/ide/collab/events，GET SSE）。
 * 首帧补发未消费的增量/快照，之后由主进程 EventEmitter 推送新帧。
 */
import type { Request, Response } from 'express';
import { getCollabRegistry } from '../../../aiRuntime/ide/collab/collabRegistry';
import type { CollabHostFrame } from '../../../aiRuntime/ide/collab/types';

/** SSE 心跳间隔 */
const HEARTBEAT_MS = 15_000;

/** 写入一个 SSE data 帧 */
function writeFrame(res: Response, payload: unknown): void {
  if (res.writableEnded) {
    return;
  }
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

/** 协作事件流 handler */
export default async function collabEventsHandler(requestData: {
  requestBody: Request;
  responseBody: Response;
}): Promise<void> {
  const { requestBody: req, responseBody: res } = requestData;
  res.set('Content-Type', 'text/event-stream');
  res.set('Cache-Control', 'no-cache');
  res.set('Connection', 'keep-alive');
  res.flushHeaders();

  const rawGuestId = req.query.guestId;
  const guestId = typeof rawGuestId === 'string' ? rawGuestId.trim() : '';
  if (!guestId) {
    writeFrame(res, { type: 'error', code: 'invalid-field', message: 'guestId is required' });
    res.end();
    return;
  }

  const registry = getCollabRegistry();
  const initial = registry.pollGuest(guestId, 0, { forceSnapshot: true });
  if (!initial.ok) {
    writeFrame(res, { type: 'error', code: initial.code, message: initial.message });
    res.end();
    return;
  }
  for (const frame of initial.value.frames) {
    writeFrame(res, { type: 'frame', frame });
  }

  const unsubscribe = registry.subscribeGuest(guestId, (frame: CollabHostFrame) => {
    writeFrame(res, { type: 'frame', frame });
  });
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, HEARTBEAT_MS);

  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
    if (!res.writableEnded) {
      res.end();
    }
  });
}
