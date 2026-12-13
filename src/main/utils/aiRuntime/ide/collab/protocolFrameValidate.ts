/**
 * 按帧类型校验字段边界并产出可安全进入业务层的 CollabFrame。
 */
import {
  COLLAB_DIGEST_CHARS,
  COLLAB_MAX_CHUNK_ENTRIES,
  COLLAB_MAX_DISPLAY_NAME_CHARS,
  COLLAB_MAX_FOLLOW_UP_ID_CHARS,
  COLLAB_MAX_ROOM_ID_CHARS,
  COLLAB_MAX_TEXT_CHARS,
  COLLAB_MAX_WRITE_TOKEN_CHARS,
  collabFail,
  collabOk,
  type CollabFrame,
  type CollabResult,
} from './types';
import {
  DIGEST_PATTERN,
  FOLLOW_UP_ID_PATTERN,
  ROOM_ID_PATTERN,
  WRITE_TOKEN_PATTERN,
  isRecord,
  readBase,
  readBoolean,
  readEntry,
  readInteger,
  readScope,
  readString,
} from './protocolFieldCore';
import { COLLAB_PROTOCOL_VERSION_V3 } from './protocolVersionCore';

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
  // info v3 写权限入口标记为可选字段，缺失时按旧版欢迎帧处理
  const protocolVersion = source.protocolVersion;
  if (protocolVersion !== undefined && typeof protocolVersion !== 'number') {
    return collabFail('invalid-field', 'protocolVersion 必须是数字');
  }
  const writeTokenRequired = source.writeTokenRequired;
  if (writeTokenRequired !== undefined && typeof writeTokenRequired !== 'boolean') {
    return collabFail('invalid-field', 'writeTokenRequired 必须是布尔值');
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

/** 校验 v3 专属帧版本：v1 及未协商版本一律拒绝 */
function readV3OnlyVersion(source: Record<string, unknown>): CollabResult<true> {
  return source.v === COLLAB_PROTOCOL_VERSION_V3
    ? collabOk(true)
    : collabFail('unsupported-version', '该帧仅支持协作协议 v3');
}

/** 校验写令牌帧：只做格式校验，错误文案绝不回显令牌值 */
function readWriteToken(source: Record<string, unknown>): CollabResult<true> {
  const version = readV3OnlyVersion(source);
  if (!version.ok) {
    return version;
  }
  const token = readString(source, 'token', COLLAB_MAX_WRITE_TOKEN_CHARS);
  if (!token.ok) {
    return token;
  }
  if (!WRITE_TOKEN_PATTERN.test(token.value)) {
    return collabFail('invalid-field', 'token 含非法字符');
  }
  return collabOk(true);
}

/** 校验追问帧：标识、内容、创建与过期时间均需合法 */
function readFollowUp(source: Record<string, unknown>): CollabResult<true> {
  const version = readV3OnlyVersion(source);
  if (!version.ok) {
    return version;
  }
  const followUpId = readString(source, 'followUpId', COLLAB_MAX_FOLLOW_UP_ID_CHARS);
  if (!followUpId.ok) {
    return followUpId;
  }
  if (!FOLLOW_UP_ID_PATTERN.test(followUpId.value)) {
    return collabFail('invalid-field', 'followUpId 含非法字符');
  }
  const text = readString(source, 'text', COLLAB_MAX_TEXT_CHARS);
  if (!text.ok) {
    return text;
  }
  const createdAt = readInteger(source, 'createdAt', 0, Number.MAX_SAFE_INTEGER);
  if (!createdAt.ok) {
    return createdAt;
  }
  const expiresAt = readInteger(source, 'expiresAt', 0, Number.MAX_SAFE_INTEGER);
  if (!expiresAt.ok) {
    return expiresAt;
  }
  // info 过期时间不得早于创建时间，0 表示不过期
  if (expiresAt.value !== 0 && expiresAt.value <= createdAt.value) {
    return collabFail('invalid-field', 'expiresAt 必须晚于 createdAt');
  }
  return collabOk(true);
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
      // info 等待输入字段为后续可选扩展，缺失时按旧状态帧处理
      const inputRequired = source.inputRequired;
      if (inputRequired !== undefined && typeof inputRequired !== 'boolean') {
        return collabFail('invalid-field', 'inputRequired 必须是布尔值');
      }
      const inputKind = source.inputKind;
      if (
        inputKind !== undefined &&
        inputKind !== 'approval' &&
        inputKind !== 'ask' &&
        inputKind !== 'dialog'
      ) {
        return collabFail('invalid-field', 'inputKind 取值非法');
      }
      if (source.waitingTitle !== undefined) {
        const waitingTitle = readString(source, 'waitingTitle', COLLAB_MAX_TEXT_CHARS, true);
        if (!waitingTitle.ok) {
          return waitingTitle;
        }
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
    case 'write-token':
      return readWriteToken(source);
    case 'follow-up':
      return readFollowUp(source);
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
