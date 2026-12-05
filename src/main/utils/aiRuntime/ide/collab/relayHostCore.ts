/**
 * relay host 侧桥接：处理 guest 上行握手/重同步，并按目标回发快照帧。
 * 纯函数只依赖房间记录与发送回调，便于脱离网络测试。
 */
import type { CollabRoomRecord } from './roomTypes';
import type {
  CollabErrorCode,
  CollabFollowUpFrame,
  CollabFrame,
  CollabHostFrame,
  CollabWriteTokenFrame,
} from './types';
import type { CollabRelayFrameMeta } from './relayClientCore';
import { buildInitialFrames } from './collabSyncCore';
import { CollabFrameQueue } from './queueCore';
import type { CollabGuestRecord } from './roomTypes';
import { buildErrorFrame } from './frameBuilders';
import { checkV3FrameAllowed } from './v3FrameCore';
import type { CollabNegotiatedProtocol } from './protocolVersionCore';
import type { CollabRelayHostV3Core } from './relayHostV3Core';

/** host 回发回调 */
export type RelayFramePublisher = (frame: CollabHostFrame, targetId: string) => boolean;

/** host 处理结果 */
export interface RelayHostHandleResult {
  /** 是否处理了该帧 */
  handled: boolean;
  /** 回发帧数量 */
  sent: number;
  /** 宿主已接受的追问（由调用方投递到后续轮队列） */
  followUp?: CollabFollowUpFrame;
  /** 是否以错误帧拒绝了该帧 */
  rejected?: boolean;
  /** 拒绝错误码（观测用，不含任何令牌） */
  code?: CollabErrorCode;
}

/** host 处理入参 */
export interface RelayHostHandleInput {
  /** 房间记录 */
  room: CollabRoomRecord;
  /** guest 上行帧 */
  frame: CollabFrame;
  /** 帧元信息 */
  meta: CollabRelayFrameMeta;
  /** 回发回调 */
  publish: RelayFramePublisher;
  /** 该 guest 的 v3 协商结果（未协商为 null） */
  negotiated?: CollabNegotiatedProtocol | null;
  /** 期望写令牌（仅内存持有） */
  writeToken?: string;
  /** host 侧 v3 状态机 */
  v3?: CollabRelayHostV3Core;
  /** 判断发送者是否仍是房间内 guest */
  isKnownGuest?: (guestId: string) => boolean;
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
export function handleRelayGuestFrame(input: RelayHostHandleInput): RelayHostHandleResult {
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
        ...(input.negotiated ? { protocolVersion: input.negotiated.version } : {}),
      }),
    };
  }
  if (frame.t === 'resync') {
    return {
      handled: true,
      sent: publishRelaySnapshot({
        room,
        guestId: meta.senderId,
        publish,
        ...(input.negotiated ? { protocolVersion: input.negotiated.version } : {}),
      }),
    };
  }
  if (frame.t === 'ping' || frame.t === 'leave') {
    return { handled: true, sent: 0 };
  }
  if (frame.t === 'write-token') {
    return handleWriteTokenFrame(input, frame);
  }
  if (frame.t === 'follow-up') {
    return handleFollowUpFrame(input, frame);
  }
  return { handled: false, sent: 0 };
}

/** 处理写令牌帧：先过 v3 协商门槛，再与内存期望令牌比较 */
function handleWriteTokenFrame(
  input: RelayHostHandleInput,
  frame: CollabWriteTokenFrame,
): RelayHostHandleResult {
  const gate = checkV3FrameAllowed(input.negotiated ?? null, 'write-token');
  if (!gate.ok) {
    return rejectGuestFrame(input, gate.code, gate.message);
  }
  if (!input.v3) {
    return rejectGuestFrame(input, 'unsupported-version', '宿主未启用 v3 写权限状态');
  }
  const accepted = input.v3.acceptWriteToken({
    guestId: input.meta.senderId,
    frame,
    ...(input.writeToken ? { expectedToken: input.writeToken } : {}),
  });
  if (!accepted.ok) {
    return rejectGuestFrame(input, accepted.code, accepted.message);
  }
  return { handled: true, sent: 0 };
}

/** 处理追问帧：校验目标会话/成员、写权限与去重过期后交给调用方投递 */
function handleFollowUpFrame(
  input: RelayHostHandleInput,
  frame: CollabFollowUpFrame,
): RelayHostHandleResult {
  const gate = checkV3FrameAllowed(input.negotiated ?? null, 'follow-up');
  if (!gate.ok) {
    return rejectGuestFrame(input, gate.code, gate.message);
  }
  if (frame.sessionId !== input.room.sessionId) {
    return rejectGuestFrame(input, 'forbidden', 'follow-up 目标会话与房间不一致');
  }
  if (input.isKnownGuest && !input.isKnownGuest(input.meta.senderId)) {
    return rejectGuestFrame(input, 'forbidden', 'follow-up 发送者已不在房间内');
  }
  if (!input.v3) {
    return rejectGuestFrame(input, 'unsupported-version', '宿主未启用 v3 追问状态');
  }
  const accepted = input.v3.acceptFollowUp({ guestId: input.meta.senderId, frame });
  if (!accepted.ok) {
    return rejectGuestFrame(input, accepted.code, accepted.message);
  }
  return { handled: true, sent: 0, followUp: accepted.value };
}

/** 回发错误帧拒绝 guest 上行，错误文案不含任何令牌 */
function rejectGuestFrame(
  input: RelayHostHandleInput,
  code: CollabErrorCode,
  message: string,
): RelayHostHandleResult {
  const errorFrame = buildErrorFrame(input.room, code, message);
  const sent = input.publish(errorFrame, input.meta.senderId) ? 1 : 0;
  return { handled: true, sent, rejected: true, code };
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
  /** 该 guest 协商出的协议版本（v3 写权限入口判定用） */
  protocolVersion?: number;
}): number {
  const guest = snapshotGuest(input.room, input.guestId, input.displayName);
  return publishFrames(input.room, guest, input.publish, input.guestId, input.protocolVersion);
}

/** 回发欢迎、快照与状态帧 */
function publishFrames(
  room: CollabRoomRecord,
  guest: CollabGuestRecord,
  publish: RelayFramePublisher,
  targetId: string,
  protocolVersion?: number,
): number {
  let sent = 0;
  for (const frame of buildInitialFrames(room, guest, { protocolVersion })) {
    if (publish(frame, targetId)) {
      sent += 1;
    }
  }
  return sent;
}
