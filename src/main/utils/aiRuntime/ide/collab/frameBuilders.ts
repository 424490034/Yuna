/**
 * 协作帧构造函数：集中维护帧字段，避免业务层散落协议细节。
 */
import {
  COLLAB_PROTOCOL_VERSION,
  type CollabEntry,
  type CollabFrame,
  type CollabHostFrame,
  type CollabOp,
  type CollabShareScope,
  type CollabSnapshotChunk,
} from './types';
import type { CollabGuestRecord, CollabRoomRecord } from './roomCore';

/** 生成帧公共字段 */
function base(sessionId: string, seq: number): { v: number; sessionId: string; seq: number } {
  return { v: COLLAB_PROTOCOL_VERSION, sessionId, seq };
}

/** 构造欢迎帧 */
export function buildWelcomeFrame(room: CollabRoomRecord, guest: CollabGuestRecord): CollabHostFrame {
  return {
    ...base(room.sessionId, guest.lastSeq),
    t: 'welcome',
    roomId: room.roomId,
    entryCount: room.entries.length,
    snapshotDigest: room.snapshotDigest,
    readOnly: guest.readOnly,
    displayName: guest.displayName,
    baseSeq: room.log.baseSeq,
  };
}

/** 构造快照分块帧 */
export function buildSnapshotFrames(
  room: CollabRoomRecord,
  chunks: readonly CollabSnapshotChunk[],
): CollabHostFrame[] {
  return chunks.map((chunk) => ({
    ...base(room.sessionId, chunk.chunkIndex),
    t: 'snapshot-chunk',
    chunkIndex: chunk.chunkIndex,
    chunkCount: chunk.chunkCount,
    entries: chunk.entries.map((entry) => entry as CollabEntry),
    digest: chunk.digest,
    final: chunk.final,
  }));
}

/** 构造增量帧 */
export function buildOpFrame(room: CollabRoomRecord, op: CollabOp): CollabHostFrame {
  return { ...base(room.sessionId, op.seq), t: 'op', op };
}

/** 构造房间状态帧 */
export function buildStateFrame(room: CollabRoomRecord): CollabHostFrame {
  return {
    ...base(room.sessionId, room.log.nextSeq - 1),
    t: 'state',
    participants: room.guests.size + 1,
    scope: room.scope,
  };
}

/** 构造结束帧 */
export function buildByeFrame(room: CollabRoomRecord, reason: string): CollabHostFrame {
  return { ...base(room.sessionId, room.log.nextSeq - 1), t: 'bye', reason };
}

/** 构造错误帧 */
export function buildErrorFrame(
  room: CollabRoomRecord,
  code: string,
  message: string,
  resync = false,
): CollabHostFrame {
  return {
    ...base(room.sessionId, room.log.nextSeq - 1),
    t: 'error',
    code,
    message,
    ...(resync ? { resync: true as const } : {}),
  };
}

/** 构造范围更新操作 */
export function buildScopeOp(seq: number, scope: CollabShareScope): CollabOp {
  return { seq, kind: 'scope-update', scope };
}

/** 断言帧为 host 帧（队列只存 host 帧） */
export function asHostFrame(frame: CollabFrame): CollabHostFrame {
  return frame as CollabHostFrame;
}
