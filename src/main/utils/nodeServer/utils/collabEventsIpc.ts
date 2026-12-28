/**
 * collabEventsIpc — 协作 guest 事件流的 IPC 桥（主进程）。
 *
 * 事件流必须走 IPC：渲染层禁止对 nodeServer 建立按窗口常驻的 HTTP 长连接，
 * fetch 流式读循环与原生事件订阅同样占用 Chromium same-origin HTTP/1.1 连接（上限
 * 6 条且全窗口共享），多窗口/语音讨论并行时挤占连接池，全部 POST /api/**
 * 排队 30s 后 canceled。本桥 attach 声明订阅、逐帧推送、detach/窗口销毁即
 * 退订，校验链与 SSE 端点（server/ideAsync/collabEvents.ts）同口径。
 */
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { IpcMainKey } from '../../../consts';
import { getCollabRegistry } from '../../aiRuntime/ide/collab/collabRegistry';
import type { CollabHostFrame } from '../../aiRuntime/ide/collab/types';

/** 渲染层 attach 请求 */
interface CollabEventsAttachRequest {
  /** 订阅 id（渲染层生成，窗口内唯一） */
  streamId?: unknown;
  /** 服务端签发的连接令牌 */
  token?: unknown;
  /** 房间 id（与令牌绑定，空串不校验） */
  roomId?: unknown;
}

/** 订阅条目 */
interface CollabEventsSubscription {
  /** 注册表退订函数 */
  unsubscribe: () => void;
}

/** 是否已注册（幂等） */
let registered = false;

/** 活跃订阅表（窗口 WebContents id → streamId → 订阅条目） */
const subscriptionsBySender = new Map<number, Map<string, CollabEventsSubscription>>();

/**
 * 取指定窗口的订阅表（不存在则创建）
 *
 * @param senderId 渲染窗口 WebContents id
 * @returns 该窗口的 streamId → 订阅条目表
 */
function getSenderSubscriptions(senderId: number): Map<string, CollabEventsSubscription> {
  let subs = subscriptionsBySender.get(senderId);
  if (!subs) {
    subs = new Map<string, CollabEventsSubscription>();
    subscriptionsBySender.set(senderId, subs);
  }
  return subs;
}

/**
 * 仅当表内仍是本次订阅时移除条目（避免旧订阅收尾误删同窗口同名新订阅）
 *
 * @param senderId 渲染窗口 WebContents id
 * @param streamId 订阅 id
 * @param entry 本次订阅条目
 */
function releaseSubscription(senderId: number, streamId: string, entry: CollabEventsSubscription): void {
  const subs = subscriptionsBySender.get(senderId);
  if (!subs || subs.get(streamId) !== entry) {
    return;
  }
  entry.unsubscribe();
  subs.delete(streamId);
  if (subs.size === 0) {
    subscriptionsBySender.delete(senderId);
  }
}

/**
 * 向渲染窗口推送一帧（窗口销毁后丢弃）
 *
 * @param sender 渲染窗口 WebContents
 * @param payload 帧载荷
 */
function sendFrame(sender: WebContents, payload: unknown): void {
  if (!sender.isDestroyed()) {
    sender.send(IpcMainKey.CollabEventsFrame, payload);
  }
}

/** 注册协作事件流 IPC（attach / detach，幂等） */
export function registerCollabEventsIpc(): void {
  if (registered) {
    return;
  }
  registered = true;

  ipcMain.handle(
    IpcMainKey.CollabEventsAttach,
    (event: IpcMainInvokeEvent, request: CollabEventsAttachRequest) => {
      const sender = event.sender;
      if (!sender || sender.isDestroyed()) {
        return { ok: false, code: 'unavailable', message: '窗口不可用' };
      }
      const streamId = typeof request?.streamId === 'string' ? request.streamId : '';
      const token = typeof request?.token === 'string' ? request.token.trim() : '';
      const requestedRoom = typeof request?.roomId === 'string' ? request.roomId.trim() : '';
      if (!streamId || !token) {
        return { ok: false, code: 'unauthorized', message: '缺少订阅 id 或连接令牌' };
      }
      // info 校验链与 SSE 端点同口径：令牌解析 → guest 角色 → 房间匹配 → 房间成员在册
      const registry = getCollabRegistry();
      const resolved = registry.resolveConnection(token);
      if (!resolved.ok) {
        return { ok: false, code: 'forbidden', message: resolved.message };
      }
      const connection = resolved.value;
      if (connection.role !== 'guest') {
        return { ok: false, code: 'forbidden', message: '只有 guest 可以订阅共享流' };
      }
      if (requestedRoom && requestedRoom !== connection.roomId) {
        return { ok: false, code: 'forbidden', message: '连接令牌与房间不匹配' };
      }
      if (!registry.hasRoomMember(connection.roomId, connection.principalId)) {
        return { ok: false, code: 'forbidden', message: '连接已不在房间内' };
      }
      const subs = getSenderSubscriptions(sender.id);
      // info 同窗口重复 attach 同 id：先退订旧订阅
      const previous = subs.get(streamId);
      if (previous) {
        releaseSubscription(sender.id, streamId, previous);
      }
      // info 首帧补快照：与 SSE 端点一致走 pollGuest(forceSnapshot) 后 ack
      const initial = registry.pollGuest(connection.roomId, connection.principalId, 0, { forceSnapshot: true });
      if (!initial.ok) {
        return { ok: false, code: initial.code, message: initial.message };
      }
      const entry: CollabEventsSubscription = {
        unsubscribe: () => undefined,
      };
      entry.unsubscribe = registry.subscribeGuest(
        connection.roomId,
        connection.principalId,
        (frame: CollabHostFrame) => {
          // info 已 detach 的订阅不再投递（防注册表解除与推送并发的迟帧）
          if (subscriptionsBySender.get(sender.id)?.get(streamId) !== entry) {
            return;
          }
          sendFrame(sender, { streamId, payload: { type: 'frame', frame } });
        },
      );
      subs.set(streamId, entry);
      // info 窗口销毁即退订（防订阅泄漏）
      sender.once('destroyed', () => {
        releaseSubscription(sender.id, streamId, entry);
      });
      for (const frame of initial.value.frames) {
        sendFrame(sender, { streamId, payload: { type: 'frame', frame } });
      }
      registry.ackGuest(connection.roomId, connection.principalId, initial.value.nextCursor);
      return { ok: true, roomId: connection.roomId };
    },
  );

  ipcMain.handle(IpcMainKey.CollabEventsDetach, (event: IpcMainInvokeEvent, streamId: unknown) => {
    if (typeof streamId !== 'string' || !streamId) {
      return false;
    }
    const sender = event.sender;
    if (!sender) {
      return false;
    }
    const entry = subscriptionsBySender.get(sender.id)?.get(streamId);
    if (!entry) {
      return false;
    }
    releaseSubscription(sender.id, streamId, entry);
    return true;
  });
}
