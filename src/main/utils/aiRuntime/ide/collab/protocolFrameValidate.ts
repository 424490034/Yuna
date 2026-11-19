/**
 * 按帧类型校验字段边界并产出可安全进入业务层的 CollabFrame。
 */
import {
  COLLAB_DIGEST_CHARS,
  COLLAB_MAX_CHUNK_ENTRIES,
  COLLAB_MAX_DISPLAY_NAME_CHARS,
  COLLAB_MAX_ROOM_ID_CHARS,
  COLLAB_MAX_TEXT_CHARS,
  collabFail,
  collabOk,
  type CollabFrame,
  type CollabResult,
} from './types';
import {
  DIGEST_PATTERN,
  ROOM_ID_PATTERN,
  isRecord,
  readBase,
  readBoolean,
  readEntry,
  readInteger,
  readScope,
  readString,
} from './protocolFieldCore';

/** 校验快照分块 */
function readSnapshotChunk(source: Record<string, unknown>): CollabResult<true> {
  const chunkIndex = readInteger(source, 'chunkIndex', 0, COLLAB_MAX_CHUNK_ENTRIES * 1000);
  if (!chunkIndex.ok) {
    return chunkIndex;
  }
  const chunkCount = readInteger(source, 'chunkCount', 1, COLLAB_MAX_CHUNK_ENTRIES * 1000);
  if (!chunkCount.ok) {
    return chunkCount;
  }
  if (chunkIndex.value >= chunkCount.value) {
    return collabFail('invalid-field', 'chunkIndex 必须小于 chunkCount');
  }
  const entries = source.entries;
  if (!Array.isArray(entries) || entries.length > COLLAB_MAX_CHUNK_ENTRIES) {
    return collabFail('invalid-field', 'entries 超出分块上限');
  }
  for (const entry of entries) {
    const parsed = readEntry(entry);
    if (!parsed.ok) {
      return parsed;
    }
  }
  const digest = readString(source, 'digest', COLLAB_DIGEST_CHARS);
  if (!digest.ok) {
    return digest;
  }
  if (digest.value.length !== COLLAB_DIGEST_CHARS || !DIGEST_PATTERN.test(digest.value)) {
    return collabFail('invalid-field', 'digest 必须是 sha256 十六进制');
  }
  const final = readBoolean(source, 'final');
  if (!final.ok) {
    return final;
  }
  // info final 必须与块位置一致，避免提前结束或尾部块被忽略
  if (final.value !== (chunkIndex.value === chunkCount.value - 1)) {
    return collabFail('invalid-field', 'final 与块位置不一致');
  }
  return collabOk(true);
}

/** 校验欢迎帧 */
function readWelcome(source: Record<string, unknown>): CollabResult<true> {
  const roomId = readString(source, 'roomId', COLLAB_MAX_ROOM_ID_CHARS);
  if (!roomId.ok) {
    return roomId;
  }
  if (!ROOM_ID_PATTERN.test(roomId.value)) {
    return collabFail('invalid-field', 'roomId 含非法字符');
  }
  const entryCount = readInteger(source, 'entryCount', 0, Number.MAX_SAFE_INTEGER);
  if (!entryCount.ok) {
    return entryCount;
  }
  const snapshotDigest = readString(source, 'snapshotDigest', COLLAB_DIGEST_CHARS);
  if (!snapshotDigest.ok) {
    return snapshotDigest;
  }
  if (snapshotDigest.value.length !== COLLAB_DIGEST_CHARS || !DIGEST_PATTERN.test(snapshotDigest.value)) {
    return collabFail('invalid-field', 'snapshotDigest 必须是 sha256 十六进制');
  }
  const baseSeq = readInteger(source, 'baseSeq', 0, Number.MAX_SAFE_INTEGER);
  if (!baseSeq.ok) {
    return baseSeq;
  }
  const readOnly = readBoolean(source, 'readOnly');
  if (!readOnly.ok) {
    return readOnly;
  }
  const displayName = readString(source, 'displayName', COLLAB_MAX_DISPLAY_NAME_CHARS, true);
  if (!displayName.ok) {
    return displayName;
  }
  return collabOk(true);
}

/** 校验增量操作 */
function readOp(source: Record<string, unknown>): CollabResult<true> {
  const inner = source.op;
  if (!isRecord(inner)) {
    return collabFail('invalid-field', 'op 必须是对象');
  }
  const seq = readInteger(inner, 'seq', 0, Number.MAX_SAFE_INTEGER);
  if (!seq.ok) {
    return seq;
  }
  if (typeof source.seq === 'number' && seq.value !== source.seq) {
    return collabFail('invalid-field', 'op.seq 必须与帧序号一致');
  }
  if (inner.kind === 'entry-append') {
    const entryId = readString(inner, 'entryId', 256);
    if (!entryId.ok) {
      return entryId;
    }
    const entry = readEntry(inner.entry);
    if (!entry.ok) {
      return entry;
    }
    return collabOk(true);
  }
  if (inner.kind === 'scope-update') {
    const scope = readScope(inner, 'scope');
    if (!scope.ok) {
      return scope;
    }
    return collabOk(true);
  }
  return collabFail('invalid-field', 'op.kind 未知');
}

/** 校验帧体（按 t 分派） */
function readFrame(source: Record<string, unknown>): CollabResult<true> {
  const tag = source.t;
  switch (tag) {
    case 'welcome':
      return readWelcome(source);
    case 'snapshot-chunk':
      return readSnapshotChunk(source);
    case 'op':
      return readOp(source);
    case 'state': {
      const participants = readInteger(source, 'participants', 0, Number.MAX_SAFE_INTEGER);
      if (!participants.ok) {
        return participants;
      }
      const scope = readScope(source, 'scope');
      if (!scope.ok) {
        return scope;
      }
      return collabOk(true);
    }
    case 'bye': {
      const reason = readString(source, 'reason', COLLAB_MAX_TEXT_CHARS);
      if (!reason.ok) {
        return reason;
      }
      return collabOk(true);
    }
    case 'error': {
      const code = readString(source, 'code', 64);
      if (!code.ok) {
        return code;
      }
      const message = readString(source, 'message', COLLAB_MAX_TEXT_CHARS);
      if (!message.ok) {
        return message;
      }
      const resync = source.resync;
      if (resync !== undefined && typeof resync !== 'boolean') {
        return collabFail('invalid-field', 'resync 必须是布尔值');
      }
      return collabOk(true);
    }
    case 'hello': {
      const roomId = readString(source, 'roomId', COLLAB_MAX_ROOM_ID_CHARS);
      if (!roomId.ok) {
        return roomId;
      }
      if (!ROOM_ID_PATTERN.test(roomId.value)) {
        return collabFail('invalid-field', 'roomId 含非法字符');
      }
      const displayName = readString(source, 'displayName', COLLAB_MAX_DISPLAY_NAME_CHARS, true);
      if (!displayName.ok) {
        return displayName;
      }
      return collabOk(true);
    }
    case 'leave':
    case 'ping':
      return collabOk(true);
    case 'resync': {
      const fromSeq = readInteger(source, 'fromSeq', 0, Number.MAX_SAFE_INTEGER);
      if (!fromSeq.ok) {
        return fromSeq;
      }
      // info 已收序号不能超过本帧声明序号，越界视为非法重同步请求
      if (typeof source.seq === 'number' && fromSeq.value > source.seq) {
        return collabFail('invalid-field', 'fromSeq 不能超过帧序号');
      }
      return collabOk(true);
    }
    case 'stop-share': {
      const roomId = readString(source, 'roomId', COLLAB_MAX_ROOM_ID_CHARS);
      if (!roomId.ok) {
        return roomId;
      }
      return ROOM_ID_PATTERN.test(roomId.value)
        ? collabOk(true)
        : collabFail('invalid-field', 'roomId 含非法字符');
    }
    default:
      return collabFail('invalid-field', `未知帧类型：${String(tag)}`);
  }
}

/** 校验完整帧对象 */
export function validateFrame(value: unknown): CollabResult<CollabFrame> {
  if (!isRecord(value)) {
    return collabFail('invalid-frame', '帧必须是对象');
  }
  const base = readBase(value);
  if (!base.ok) {
    return base;
  }
  const body = readFrame(value);
  if (!body.ok) {
    return body;
  }
  return collabOk(value as unknown as CollabFrame);
}
