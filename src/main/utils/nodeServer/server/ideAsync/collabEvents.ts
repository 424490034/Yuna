/**
 * 协作 guest 事件流（/ide/collab/events，GET SSE）。
 * 必须携带服务端签发的连接令牌；令牌与房间绑定，首帧补发未确认的增量/快照。
 */
import type { Request, Response } from 'express';
import { getCollabRegistry } from '../../../aiRuntime/ide/collab/collabRegistry';
import type { CollabHostFrame } from '../../../aiRuntime/ide/collab/types';

/** SSE 心跳间隔 */
const HEARTBEAT_MS = 15_000;

/** 连接令牌请求头 */
const TOKEN_HEADER = 'x-collab-token';

/** 房间标识请求头 */
const ROOM_HEADER = 'x-collab-room';

/** 写入一个 SSE data 帧 */
function writeFrame(res: Response, payload: unknown): void {
  if (res.writableEnded) {
    return;
  }
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

/** 读取单值请求头 */
function readHeader(req: Request, name: string): string {
  const value = req.headers[name];
  if (typeof value === 'string') {
    return value.trim();
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0].trim();
  }
  return '';
}

/** 拒绝请求并返回状态码 */
function reject(res: Response, status: number, code: string, message: string): void {
  if (res.writableEnded) {
    return;
  }
  res.status(status).json({ ok: false, code, error: message });
}

/** 协作事件流 handler */
export default async function collabEventsHandler(requestData: {
  requestBody: Request;
  responseBody: Response;
}): Promise<void> {
  const { requestBody: req, responseBody: res } = requestData;
  const token = readHeader(req, TOKEN_HEADER);
  if (!token) {
    reject(res, 401, 'unauthorized', '缺少协作连接令牌');
    return;
  }
  const registry = getCollabRegistry();
  const resolved = registry.resolveConnection(token);
  if (!resolved.ok) {
    reject(res, 403, 'forbidden', resolved.message);
    return;
  }
  const connection = resolved.value;
  if (connection.role !== 'guest') {
    reject(res, 403, 'forbidden', '只有 guest 可以订阅共享流');
    return;
  }
  const requestedRoom =
    readHeader(req, ROOM_HEADER) ||
    (typeof req.query.roomId === 'string' ? req.query.roomId.trim() : '');
  if (requestedRoom && requestedRoom !== connection.roomId) {
    reject(res, 403, 'forbidden', '连接令牌与房间不匹配');
    return;
  }
  if (!registry.hasRoomMember(connection.roomId, connection.principalId)) {
    reject(res, 403, 'forbidden', '连接已不在房间内');
    return;
  }

  res.set('Content-Type', 'text/event-stream');
  res.set('Cache-Control', 'no-cache');
  res.set('Connection', 'keep-alive');
  res.flushHeaders();

  const initial = registry.pollGuest(connection.roomId, connection.principalId, 0, { forceSnapshot: true });
  if (!initial.ok) {
    writeFrame(res, { type: 'error', code: initial.code, message: initial.message });
    res.end();
    return;
  }
  for (const frame of initial.value.frames) {
    writeFrame(res, { type: 'frame', frame });
  }
  registry.ackGuest(connection.roomId, connection.principalId, initial.value.nextCursor);

  // info 设计取舍：实时帧走订阅直推，不写入未确认队列。SSE 协议当前没有流内 ack 游标，
  // info 若入队则连接存活期间无法随 poll ack 清理（poll 仅在流失败回落后发生），
  // info 队列会持续膨胀并触发丢弃；因此断线恢复依赖重连首帧强制快照重建。
  // info 有界队列仍用于轮询/订阅建立前的补帧，二者共同构成「有界队列 + 快照兜底」。
  const unsubscribe = registry.subscribeGuest(
    connection.roomId,
    connection.principalId,
    (frame: CollabHostFrame) => {
      writeFrame(res, { type: 'frame', frame });
    },
  );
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
