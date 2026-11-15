/**
 * relay host 侧桥接：处理 guest 上行握手/重同步，并按目标回发快照帧。
 * 纯函数只依赖房间记录与发送回调，便于脱离网络测试。
 */
import type { CollabRoomRecord } from './roomTypes';
import type { CollabFrame, CollabHostFrame } from './types';
import type { CollabRelayFrameMeta } from './relayClientCore';
import { buildInitialFrames } from './collabSyncCore';
import { CollabFrameQueue } from './queueCore';
import type { CollabGuestRecord } from './roomTypes';

/** host 回发回调 */
export type RelayFramePublisher = (frame: CollabHostFrame, targetId: string) => boolean;

/** host 处理结果 */
export interface RelayHostHandleResult {
  /** 是否处理了该帧 */
  handled: boolean;
  /** 回发帧数量 */
  sent: number;
}

/** 构造只用于生成快照的临时 guest */
function snapshotGuest(room: CollabRoomRecord, guestId: string, displayName?: string): CollabGuestRecord {
  return {
    guestId,
    displayName: displayName?.trim() || 'guest',
    readOnly: room.readOnly,
    joinedAt: room.createdAt,
    lastSeenAt: Date.now(),
    entries: [...room.entries],
    lastSeq: room.log.nextSeq - 1,
    ackSeq: room.log.nextSeq - 1,
    snapshotSent: true,
    deliveredCursor: 0,
    entryIds: new Set(room.entryIds),
    queue: new CollabFrameQueue(),
    resyncRequired: false,
  };
}

/** host 处理 relay guest 上行帧 */
export function handleRelayGuestFrame(input: {
  room: CollabRoomRecord;
  frame: CollabFrame;
  meta: CollabRelayFrameMeta;
  publish: RelayFramePublisher;
}): RelayHostHandleResult {
  const { room, frame, meta, publish } = input;
  if (meta.role !== 'guest') {
    return { handled: false, sent: 0 };
  }
  if (frame.t === 'hello') {
    return {
      handled: true,
      sent: publishRelaySnapshot({
        room,
        guestId: meta.senderId,
        ...(frame.displayName ? { displayName: frame.displayName } : {}),
        publish,
      }),
    };
  }
  if (frame.t === 'resync') {
    return {
      handled: true,
      sent: publishRelaySnapshot({ room, guestId: meta.senderId, publish }),
    };
  }
  if (frame.t === 'ping' || frame.t === 'leave') {
    return { handled: true, sent: 0 };
  }
  return { handled: false, sent: 0 };
}

/** 向指定 relay guest 回发完整快照 */
export function publishRelaySnapshot(input: {
  /** 房间记录 */
  room: CollabRoomRecord;
  /** guest 标识 */
  guestId: string;
  /** 显示名 */
  displayName?: string;
  /** 回发回调 */
  publish: RelayFramePublisher;
}): number {
  const guest = snapshotGuest(input.room, input.guestId, input.displayName);
  return publishFrames(input.room, guest, input.publish, input.guestId);
}

/** 回发欢迎、快照与状态帧 */
function publishFrames(
  room: CollabRoomRecord,
  guest: CollabGuestRecord,
  publish: RelayFramePublisher,
  targetId: string,
): number {
  let sent = 0;
  for (const frame of buildInitialFrames(room, guest)) {
    if (publish(frame, targetId)) {
      sent += 1;
    }
  }
  return sent;
}
