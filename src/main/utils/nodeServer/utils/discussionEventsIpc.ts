/**
 * discussionEventsIpc — 语音讨论事件流的 IPC 桥（主进程）。
 *
 * 事件流必须走 IPC：渲染层禁止对 nodeServer 建立按窗口常驻的 HTTP 长连接，
 * Chromium same-origin HTTP/1.1 连接上限 6 条且全窗口共享，常驻事件流会在多窗口场景
 * 挤占连接池，导致全部 POST /api/** 排队 30s 后 canceled（历史事故）。
 * 本桥由渲染层 invoke attach 声明订阅，主进程订阅 discussionEventBus
 * 后经 webContents.send 逐事件推送；detach / 窗口销毁即退订。
 *
 * 语义与 SSE 端点（server/ai/discussion/events.ts）同口径：首帧推 snapshot
 * （带 sessionId 回真实快照，无参/会话不存在回 state null）；随后仅推送归属
 * 该会话或无归属的事件。
 */
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { IpcMainKey } from '../../../consts';
import type { DiscussionEvent } from '../../../../shared/ide/discussionSettings';
import { discussionEventBus } from '../server/ai/discussion/discussionEventBus';
import { discussionSessionCore } from '../server/ai/discussion/discussionSessionCore';

/** 渲染层 attach 请求 */
interface DiscussionEventsAttachRequest {
  /** 订阅 id（渲染层生成，窗口内唯一） */
  streamId?: unknown;
  /** 归属会话 id（空串订阅不过滤） */
  sessionId?: unknown;
}

/** 订阅条目（总线退订函数 + 归属会话） */
interface DiscussionEventsSubscription {
  /** 事件总线退订函数 */
  unsubscribe: () => void;
  /** 归属会话 id（空串不过滤） */
  sessionId: string;
}

/** 是否已注册（幂等） */
let registered = false;

/** 活跃订阅表（窗口 WebContents id → streamId → 订阅条目） */
const subscriptionsBySender = new Map<number, Map<string, DiscussionEventsSubscription>>();

/**
 * 取指定窗口的订阅表（不存在则创建）
 *
 * @param senderId 渲染窗口 WebContents id
 * @returns 该窗口的 streamId → 订阅条目表
 */
function getSenderSubscriptions(senderId: number): Map<string, DiscussionEventsSubscription> {
  let subs = subscriptionsBySender.get(senderId);
  if (!subs) {
    subs = new Map<string, DiscussionEventsSubscription>();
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
function releaseSubscription(senderId: number, streamId: string, entry: DiscussionEventsSubscription): void {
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
    sender.send(IpcMainKey.DiscussionEventsFrame, payload);
  }
}

/** 注册讨论事件流 IPC（attach / detach，幂等） */
export function registerDiscussionEventsIpc(): void {
  if (registered) {
    return;
  }
  registered = true;

  ipcMain.handle(
    IpcMainKey.DiscussionEventsAttach,
    (event: IpcMainInvokeEvent, request: DiscussionEventsAttachRequest) => {
      const sender = event.sender;
      if (!sender || sender.isDestroyed()) {
        return false;
      }
      const streamId = typeof request?.streamId === 'string' ? request.streamId : '';
      if (!streamId) {
        return false;
      }
      const sessionId = typeof request?.sessionId === 'string' ? request.sessionId : '';
      const subs = getSenderSubscriptions(sender.id);
      // info 同窗口重复 attach 同 id：先退订旧订阅，保持订阅表与渲染层单活语义一致
      const previous = subs.get(streamId);
      if (previous) {
        releaseSubscription(sender.id, streamId, previous);
      }
      // info 首帧快照与 SSE 端点同口径：命中活跃会话回真实快照，否则 state null
      let state: ReturnType<typeof discussionSessionCore.getSnapshot> | null = null;
      if (sessionId) {
        try {
          state = discussionSessionCore.getSnapshot(sessionId);
        } catch {
          state = null;
        }
      }
      const entry: DiscussionEventsSubscription = {
        sessionId,
        unsubscribe: () => undefined,
      };
      entry.unsubscribe = discussionEventBus.subscribe((evt: DiscussionEvent) => {
        // info 归属过滤与 SSE 端点一致：带归属且非本订阅会话的事件丢弃，无归属放行
        if (sessionId && typeof evt.sessionId === 'string' && evt.sessionId !== sessionId) {
          return;
        }
        sendFrame(sender, { streamId, event: evt });
      });
      subs.set(streamId, entry);
      // info 窗口销毁即退订（防订阅泄漏）
      sender.once('destroyed', () => {
        releaseSubscription(sender.id, streamId, entry);
      });
      sendFrame(sender, {
        streamId,
        event: {
          type: 'snapshot',
          state,
          sessionId: state?.sessionId ?? sessionId,
        },
      });
      return true;
    },
  );

  ipcMain.handle(IpcMainKey.DiscussionEventsDetach, (event: IpcMainInvokeEvent, streamId: unknown) => {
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
