/**
 * 房间、参与者和权限的纯状态机。
 * 权限规则集中在此：只有 host 能停止共享、换房或修改共享范围。
 */
import { randomBytes } from 'node:crypto';
import { normalizeDisplayName, verifyRoomPassphrase, type CollabRoomSecrets } from './cryptoCore';
import { CollabFrameQueue, type CollabQueueLimits } from './queueCore';
import { createOpLog } from './opLogCore';
import { entriesDigest } from './snapshotCore';
import type { CollabEntry, CollabFrame, CollabResult, CollabShareScope } from './types';
import { collabFail, collabOk } from './types';
import type { CollabGuestRecord, CollabRoomRecord } from './roomTypes';

export type {
  CollabGuestRecord,
  CollabGuestView,
  CollabRoomRecord,
  CollabRoomView,
} from './roomTypes';
export { guestView, roomView } from './roomViewCore';

/** 创建房间入参 */
export interface CreateRoomInput {
  /** host 标识（缺省生成） */
  hostId?: string;
  /** 会话标识 */
  sessionId: string;
  /** 共享范围 */
  scope?: CollabShareScope;
  /** 是否只读 */
  readOnly?: boolean;
  /** 房间口令 */
  passphrase?: string;
  /** 指定房间号（测试用） */
  roomId?: string;
  /** 时间基准 */
  now?: number;
  /** 口令材料（换房复用） */
  secrets?: CollabRoomSecrets;
  /** 期望写令牌（仅内存持有） */
  writeToken?: string;
}

/** 创建房间记录 */
export function createRoomRecord(input: CreateRoomInput): CollabRoomRecord {
  const now = input.now ?? Date.now();
  return {
    roomId: input.roomId ?? randomBytes(9).toString('base64url'),
    hostId: input.hostId ?? randomBytes(9).toString('base64url'),
    sessionId: input.sessionId,
    scope: input.scope ?? 'session',
    readOnly: input.readOnly ?? true,
    createdAt: now,
    updatedAt: now,
    lastHostSeenAt: now,
    ...(input.secrets ? { secrets: input.secrets } : {}),
    ...(input.writeToken ? { writeToken: input.writeToken } : {}),
    log: createOpLog(),
    snapshotDigest: entriesDigest([]),
    entries: [],
    entryIds: new Set<string>(),
    guests: new Map<string, CollabGuestRecord>(),
  };
}

/** 加入房间入参 */
export interface JoinRoomInput {
  /** guest 标识（缺省生成） */
  guestId?: string;
  /** 显示名 */
  displayName?: string;
  /** 房间口令 */
  passphrase?: string;
  /** 队列预算 */
  queueLimits?: CollabQueueLimits;
  /** 时间基准 */
  now?: number;
}

/** 校验口令并按房间只读策略加入 */
export function joinRoomRecord(
  room: CollabRoomRecord,
  input: JoinRoomInput,
): CollabResult<CollabGuestRecord> {
  if (room.secrets && !verifyRoomPassphrase(input.passphrase, room.secrets)) {
    return collabFail('invalid-passphrase', '房间口令不正确');
  }
  const now = input.now ?? Date.now();
  const guest: CollabGuestRecord = {
    guestId: input.guestId ?? randomBytes(9).toString('base64url'),
    displayName: normalizeDisplayName(input.displayName),
    readOnly: room.readOnly,
    joinedAt: now,
    lastSeenAt: now,
    entries: [],
    lastSeq: room.log.nextSeq - 1,
    ackSeq: room.log.nextSeq - 1,
    snapshotSent: false,
    deliveredCursor: 0,
    entryIds: new Set<string>(),
    queue: new CollabFrameQueue(input.queueLimits),
    resyncRequired: false,
  };
  room.guests.set(guest.guestId, guest);
  room.updatedAt = now;
  return collabOk(guest);
}

/** 离开房间；host 离开等同结束共享 */
export function leaveRoomRecord(room: CollabRoomRecord, actorId: string): { ended: boolean; leftGuest: boolean } {
  if (actorId === room.hostId) {
    return { ended: true, leftGuest: false };
  }
  return { ended: false, leftGuest: room.guests.delete(actorId) };
}

/** 停止共享：仅 host 可执行，单个 guest 调用必须被拒绝 */
export function stopShareRecord(room: CollabRoomRecord, actorId: string): CollabResult<true> {
  if (actorId !== room.hostId) {
    return collabFail('forbidden', '只有 host 可以停止共享');
  }
  return collabOk(true);
}

/** 修改共享范围：仅 host 可执行 */
export function updateScopeRecord(
  room: CollabRoomRecord,
  actorId: string,
  scope: CollabShareScope,
): CollabResult<true> {
  if (actorId !== room.hostId) {
    return collabFail('forbidden', '只有 host 可以修改共享范围');
  }
  room.scope = scope;
  room.updatedAt = Date.now();
  return collabOk(true);
}

/** 换房：清理旧 guest，沿用 host 身份与会话 */
export function switchRoomRecord(
  room: CollabRoomRecord,
  actorId: string,
  input: { sessionId: string; scope?: CollabShareScope; readOnly?: boolean; now?: number },
): CollabResult<CollabRoomRecord> {
  if (actorId !== room.hostId) {
    return collabFail('forbidden', '只有 host 可以换房');
  }
  const next = createRoomRecord({
    hostId: room.hostId,
    sessionId: input.sessionId,
    scope: input.scope ?? room.scope,
    readOnly: input.readOnly ?? room.readOnly,
    ...(room.secrets ? { secrets: room.secrets } : {}),
    ...(room.writeToken ? { writeToken: room.writeToken } : {}),
    now: input.now,
  });
  return collabOk(next);
}

/** 清理超时 guest 与离线 host */
export function sweepRoomRecord(
  room: CollabRoomRecord,
  now: number,
  guestTimeoutMs: number,
  hostOfflineTimeoutMs: number,
): { removedGuests: string[]; hostOffline: boolean } {
  const removedGuests: string[] = [];
  for (const [guestId, guest] of room.guests) {
    if (now - guest.lastSeenAt > guestTimeoutMs) {
      room.guests.delete(guestId);
      removedGuests.push(guestId);
    }
  }
  if (removedGuests.length > 0) {
    room.updatedAt = now;
  }
  return { removedGuests, hostOffline: now - room.lastHostSeenAt > hostOfflineTimeoutMs };
}

/** 刷新 guest 心跳 */
export function touchGuest(room: CollabRoomRecord, guestId: string, now = Date.now()): boolean {
  const guest = room.guests.get(guestId);
  if (!guest) {
    return false;
  }
  guest.lastSeenAt = now;
  return true;
}

/** 入队 guest 帧；预算溢出时标记必须 resync */
export function enqueueGuestFrame(
  guest: CollabGuestRecord,
  frame: CollabFrame,
  kind: 'snapshot' | 'op' | 'state',
  bytes: number,
): { accepted: boolean; droppedSeqs: number[] } {
  const result = guest.queue.push({ frame, bytes, kind });
  if (result.droppedSeqs.length > 0) {
    guest.resyncRequired = true;
  }
  return { accepted: result.accepted, droppedSeqs: result.droppedSeqs };
}

/** 用快照重置 guest 副本 */
export function resetGuestReplica(
  guest: CollabGuestRecord,
  entries: readonly CollabEntry[],
  lastSeq: number,
): void {
  guest.entries = [...entries];
  guest.entryIds = new Set(entries.map((entry, index) => {
    const id = entry.id;
    return typeof id === 'string' && id.length > 0 ? id : `entry-${index + 1}`;
  }));
  guest.lastSeq = lastSeq;
  guest.ackSeq = lastSeq;
  guest.resyncRequired = false;
}

/** 校验帧是否允许投递给当前房间成员（跨房间/会话事件显式拒绝） */
export function checkHostFrameDelivery(room: CollabRoomRecord, frame: CollabFrame): CollabResult<true> {
  switch (frame.t) {
    case 'welcome': {
      if (frame.roomId !== room.roomId) {
        return collabFail('forbidden', `事件房间号 ${frame.roomId} 与当前房间 ${room.roomId} 不一致`);
      }
      break;
    }
    case 'snapshot-chunk':
    case 'op':
    case 'state':
    case 'bye':
    case 'error': {
      break;
    }
    default: {
      return collabFail('invalid-field', `共享范围 ${room.scope} 不支持事件类型: ${String(frame.t)}`);
    }
  }
  if (frame.sessionId !== room.sessionId) {
    return collabFail('forbidden', `事件会话 ${frame.sessionId} 不属于当前房间会话 ${room.sessionId}`);
  }
  return collabOk(true);
}
