/**
 * host 会话增量同步引擎：读取会话缓存、diff、追加日志并投递帧。
 */
import type { EventEmitter } from 'node:events';
import { CollabFrameQueue, estimateJsonBytes } from './queueCore';
import { appendOp, entryIdOf } from './opLogCore';
import { applyGuestEntry, diffEntries, entryKey, upsertEntry } from './replicaCore';
import { shrinkEntryForReplication } from './replicationShrinkCore';
import { DEFAULT_SNAPSHOT_CHUNK_SIZE, buildSnapshotChunks, entriesDigest } from './snapshotCore';
import { checkHostFrameDelivery, enqueueGuestFrame } from './roomCore';
import type { CollabGuestRecord, CollabRoomRecord } from './roomTypes';
import type { CollabSessionSource } from './sessionSource';
import type { CollabSettings } from './settingsCore';
import type { CollabEntry, CollabHostFrame } from './types';
import {
  buildErrorFrame,
  buildOpFrame,
  buildSnapshotFrames,
  buildStateFrame,
  buildWelcomeFrame,
  type CollabWelcomeFrameOptions,
} from './frameBuilders';

/** 同步引擎上下文 */
export interface CollabSyncContext {
  /** 会话数据源 */
  source: CollabSessionSource;
  /** 协作设置 */
  settings: CollabSettings;
  /** 事件总线 */
  events: EventEmitter;
  /** host 帧镜像回调（可选 relay） */
  onHostFrame?: (room: CollabRoomRecord, frame: CollabHostFrame) => void;
}

/** guest 帧频道名（房间隔离，避免同 guestId 跨房间泄漏） */
export function guestChannel(roomId: string, guestId: string): string {
  return `room:${roomId}:guest:${guestId}`;
}

/** guest 结束频道名（房间隔离） */
export function guestEndedChannel(roomId: string, guestId: string): string {
  return `room:${roomId}:guest-ended:${guestId}`;
}

/** 构造 host 视角的临时 guest（仅用于生成初始帧） */
export function createHostPseudoGuest(room: CollabRoomRecord): CollabGuestRecord {
  return {
    guestId: room.hostId,
    displayName: 'host',
    readOnly: room.readOnly,
    joinedAt: room.createdAt,
    lastSeenAt: room.lastHostSeenAt,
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

/** 构造欢迎 + 快照 + 状态帧 */
export function buildInitialFrames(
  room: CollabRoomRecord,
  guest: CollabGuestRecord,
  options?: CollabWelcomeFrameOptions,
): CollabHostFrame[] {
  const chunks = buildSnapshotChunks(room.entries, DEFAULT_SNAPSHOT_CHUNK_SIZE);
  return [buildWelcomeFrame(room, guest, options), ...buildSnapshotFrames(room, chunks), buildStateFrame(room)];
}

/** 向 guest 投递帧：有订阅者直接推送，否则入队 */
export function deliverFrame(
  ctx: CollabSyncContext,
  room: CollabRoomRecord,
  guest: CollabGuestRecord,
  frame: CollabHostFrame,
  kind: 'snapshot' | 'op' | 'state',
): boolean {
  const guard = checkHostFrameDelivery(room, frame);
  if (!guard.ok) {
    return false;
  }
  ctx.onHostFrame?.(room, frame);
  const channel = guestChannel(room.roomId, guest.guestId);
  if (ctx.events.listenerCount(channel) > 0) {
    ctx.events.emit(channel, frame);
    return true;
  }
  const result = enqueueGuestFrame(guest, frame, kind, estimateJsonBytes(frame));
  if (result.droppedSeqs.length > 0) {
    guest.resyncRequired = true;
  }
  return result.accepted;
}

/** 同步宿主活动态：变化时向全部 guest 广播状态帧 */
function syncSessionState(ctx: CollabSyncContext, room: CollabRoomRecord): void {
  const readState = ctx.source.readState;
  if (!readState) {
    return;
  }
  const next = readState(room.sessionId);
  if (!next) {
    return;
  }
  const json = JSON.stringify(next);
  if (json === room.sessionStateJson) {
    return;
  }
  room.sessionState = next;
  room.sessionStateJson = json;
  const frame = buildStateFrame(room);
  for (const guest of room.guests.values()) {
    deliverFrame(ctx, room, guest, frame, 'state');
  }
}

/** 读取最新会话并 diff 出增量；前缀变化时整段重同步 */
export function syncRoom(ctx: CollabSyncContext, room: CollabRoomRecord): void {
  syncSessionState(ctx, room);
  const raw = ctx.source.readEntries(room.sessionId);
  if (!raw) {
    return;
  }
  const next = raw.map((entry) => shrinkEntryForReplication(entry, ctx.settings.maxReplicatedBytes));
  const diff = diffEntries(room.entries, next);
  if (diff.resync) {
    resyncRoom(ctx, room, next);
    return;
  }
  let baseIndex = room.entries.length;
  for (const entry of diff.changed) {
    const key = entryIdOf(entry, entryKey(entry, baseIndex));
    const seq = room.log.nextSeq;
    const op = { seq, kind: 'entry-append' as const, entryId: key, entry };
    const appended = appendOp(room.log, op);
    if (!appended.accepted) {
      continue;
    }
    upsertEntry(room.entries, room.entryIds, entry, key);
    for (const guest of room.guests.values()) {
      const frame = buildOpFrame(room, op);
      if (deliverFrame(ctx, room, guest, frame, 'op')) {
        applyGuestEntry(guest, entry, op.seq, key);
      }
    }
    baseIndex += 1;
  }
  room.snapshotDigest = entriesDigest(room.entries);
}

/** 整段重同步：重置日志并通知 guest 重新收快照 */
function resyncRoom(ctx: CollabSyncContext, room: CollabRoomRecord, entries: CollabEntry[]): void {
  room.entries = entries;
  room.entryIds = new Set(entries.map((entry, index) => entryKey(entry, index)));
  room.snapshotDigest = entriesDigest(entries);
  room.log.ops = [];
  room.log.bytes = 0;
  room.log.baseSeq = room.log.nextSeq;
  for (const guest of room.guests.values()) {
    guest.resyncRequired = true;
    const frame = buildErrorFrame(room, 'resync-required', '会话结构变化，需要重新同步', true);
    deliverFrame(ctx, room, guest, frame, 'state');
  }
}
