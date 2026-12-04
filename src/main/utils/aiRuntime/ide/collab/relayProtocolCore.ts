/**
 * relay 协议纯 core：消息边界校验、房间与发送者校验、帧载荷解封。
 * relay 只负责转发，所有进入业务层的帧都必须经过本模块校验。
 */
import {
  COLLAB_MAX_FRAME_BYTES,
  COLLAB_MAX_ROOM_ID_CHARS,
  collabFail,
  collabOk,
  type CollabFrame,
  type CollabResult,
} from './types';
import { ROOM_ID_PATTERN, isRecord, readInteger, readString } from './protocolFieldCore';
import { openJson } from './cryptoCore';
import { decodeFrame } from './protocolCore';
import {
  parseOptionalProtocolDescriptor,
  type CollabProtocolCapability,
} from './protocolVersionCore';

/** relay 协议版本 */
export const COLLAB_RELAY_PROTOCOL_VERSION = 1;

/** relay 角色 */
export type CollabRelayRole = 'host' | 'guest';

/** relay 发送者标识最大长度 */
export const COLLAB_RELAY_MAX_SENDER_CHARS = 128;

/** relay 盐/校验值最大长度 */
const MAX_SECRET_CHARS = 256;

/** relay 载荷最大长度（密封后 base64 约为原文 4/3） */
const MAX_PAYLOAD_CHARS = Math.ceil((COLLAB_MAX_FRAME_BYTES * 4) / 3) + 1024;

/** relay 发送者标识字符集 */
export const SENDER_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** relay 握手消息 */
export interface CollabRelayAuthMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'auth';
  /** 访问令牌 */
  token: string;
}

/** relay 加入消息 */
export interface CollabRelayJoinMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'join';
  /** 房间标识 */
  roomId: string;
  /** 发送者标识 */
  senderId: string;
  /** 角色 */
  role: CollabRelayRole;
  /** 显示名 */
  displayName?: string;
  /** 协作协议版本（缺省视为 v1 基线） */
  protocolVersion?: number;
  /** 声明的协作能力列表（未知能力将被裁剪） */
  capabilities?: CollabProtocolCapability[];
}

/** relay 离开消息 */
export interface CollabRelayLeaveMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'leave';
  /** 房间标识 */
  roomId: string;
  /** 发送者标识 */
  senderId: string;
}

/** relay 心跳消息 */
export interface CollabRelayPingMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'ping';
  /** 房间标识 */
  roomId: string;
  /** 发送者标识 */
  senderId: string;
}

/** relay 帧消息 */
export interface CollabRelayFrameMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'frame';
  /** 房间标识 */
  roomId: string;
  /** 发送者标识 */
  senderId: string;
  /** 发送者角色 */
  role: CollabRelayRole;
  /** 目标接收者（缺省广播） */
  targetId?: string;
  /** 房间口令盐（未密封时缺省） */
  salt?: string;
  /** 房间口令校验值 */
  verifier?: string;
  /** 是否密封 */
  sealed?: boolean;
  /** 帧载荷（JSON 字符串或密封 base64） */
  payload: string;
}

/** relay 对端加入消息 */
export interface CollabRelayPeerJoinedMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'peer-joined';
  /** 房间标识 */
  roomId: string;
  /** 对端标识 */
  senderId: string;
  /** 对端角色 */
  role: CollabRelayRole;
  /** 对端显示名 */
  displayName?: string;
  /** 对端协作协议版本 */
  protocolVersion?: number;
  /** 对端声明的协作能力 */
  capabilities?: CollabProtocolCapability[];
}

/** relay 对端离开消息 */
export interface CollabRelayPeerLeftMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'peer-left';
  /** 房间标识 */
  roomId: string;
  /** 对端标识 */
  senderId: string;
}

/** relay 欢迎消息 */
export interface CollabRelayWelcomeMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'welcome';
  /** 房间标识 */
  roomId: string;
  /** 服务端标识 */
  senderId?: string;
  /** 当前角色 */
  role?: CollabRelayRole;
  /** 服务端协作协议版本 */
  protocolVersion?: number;
  /** 服务端声明的协作能力 */
  capabilities?: CollabProtocolCapability[];
}

/** relay 错误消息 */
export interface CollabRelayErrorMessage {
  /** 协议版本 */
  v: number;
  /** 消息类型 */
  type: 'error';
  /** 房间标识（可缺省） */
  roomId?: string;
  /** 错误码 */
  code: string;
  /** 错误描述 */
  message: string;
}

/** relay 客户端下行消息 */
export type CollabRelayInbound =
  | CollabRelayFrameMessage
  | CollabRelayPeerJoinedMessage
  | CollabRelayPeerLeftMessage
  | CollabRelayWelcomeMessage
  | CollabRelayErrorMessage;

/** relay 客户端上行消息 */
export type CollabRelayOutbound =
  | CollabRelayAuthMessage
  | CollabRelayJoinMessage
  | CollabRelayLeaveMessage
  | CollabRelayPingMessage
  | CollabRelayFrameMessage;

/** relay 帧发送入参 */
export interface RelayFrameEnvelopeInput {
  /** 房间标识 */
  roomId: string;
  /** 发送者标识 */
  senderId: string;
  /** 发送者角色 */
  role: CollabRelayRole;
  /** 帧载荷 */
  payload: string;
  /** 目标接收者 */
  targetId?: string;
  /** 是否密封 */
  sealed?: boolean;
  /** 房间盐 */
  salt?: string;
  /** 口令校验值 */
  verifier?: string;
}

/** 读取 relay 角色 */
function readRole(source: Record<string, unknown>, allowEmpty: boolean): CollabResult<CollabRelayRole | undefined> {
  const value = source.role;
  if (value === undefined && allowEmpty) {
    return collabOk(undefined);
  }
  if (value === 'host' || value === 'guest') {
    return collabOk(value);
  }
  return collabFail('invalid-field', 'role 必须是 host 或 guest');
}

/** 读取 roomId */
function readRoomId(source: Record<string, unknown>): CollabResult<string> {
  const roomId = readString(source, 'roomId', COLLAB_MAX_ROOM_ID_CHARS);
  if (!roomId.ok) {
    return roomId;
  }
  return ROOM_ID_PATTERN.test(roomId.value)
    ? collabOk(roomId.value)
    : collabFail('invalid-field', 'roomId 含非法字符');
}

/** 读取 senderId */
function readSenderId(source: Record<string, unknown>): CollabResult<string> {
  const senderId = readString(source, 'senderId', COLLAB_RELAY_MAX_SENDER_CHARS);
  if (!senderId.ok) {
    return senderId;
  }
  return SENDER_ID_PATTERN.test(senderId.value)
    ? collabOk(senderId.value)
    : collabFail('invalid-field', 'senderId 含非法字符');
}

/** 读取可选文本 */
function readOptionalText(
  source: Record<string, unknown>,
  key: string,
  maxChars: number,
): CollabResult<string | undefined> {
  const value = source[key];
  if (value === undefined) {
    return collabOk(undefined);
  }
  if (typeof value !== 'string' || value.length > maxChars) {
    return collabFail('invalid-field', `${key} 非法`);
  }
  return collabOk(value);
}

/** 读取可选的协作协议协商描述（版本/能力缺省时保持未声明） */
function readProtocolDescriptor(
  source: Record<string, unknown>,
): CollabResult<{ protocolVersion?: number; capabilities?: CollabProtocolCapability[] }> {
  const descriptor = parseOptionalProtocolDescriptor(source);
  if (!descriptor.ok) {
    return descriptor;
  }
  if (!descriptor.value) {
    return collabOk({});
  }
  return collabOk({
    protocolVersion: descriptor.value.protocolVersion,
    capabilities: descriptor.value.capabilities,
  });
}

/** 校验帧消息 */
function readFrameMessage(source: Record<string, unknown>): CollabResult<CollabRelayFrameMessage> {
  const roomId = readRoomId(source);
  if (!roomId.ok) {
    return roomId;
  }
  const senderId = readSenderId(source);
  if (!senderId.ok) {
    return senderId;
  }
  const role = readRole(source, false);
  if (!role.ok) {
    return role;
  }
  if (!role.value) {
    return collabFail('invalid-field', 'role 不能为空');
  }
  const payload = readString(source, 'payload', MAX_PAYLOAD_CHARS);
  if (!payload.ok) {
    return payload;
  }
  if (source.sealed !== undefined && typeof source.sealed !== 'boolean') {
    return collabFail('invalid-field', 'sealed 必须是布尔值');
  }
  const targetId = readOptionalText(source, 'targetId', COLLAB_RELAY_MAX_SENDER_CHARS);
  if (!targetId.ok) {
    return targetId;
  }
  if (targetId.value && !SENDER_ID_PATTERN.test(targetId.value)) {
    return collabFail('invalid-field', 'targetId 含非法字符');
  }
  const salt = readOptionalText(source, 'salt', MAX_SECRET_CHARS);
  if (!salt.ok) {
    return salt;
  }
  const verifier = readOptionalText(source, 'verifier', MAX_SECRET_CHARS);
  if (!verifier.ok) {
    return verifier;
  }
  return collabOk({
    v: COLLAB_RELAY_PROTOCOL_VERSION,
    type: 'frame',
    roomId: roomId.value,
    senderId: senderId.value,
    role: role.value,
    payload: payload.value,
    ...(targetId.value ? { targetId: targetId.value } : {}),
    ...(salt.value ? { salt: salt.value } : {}),
    ...(verifier.value ? { verifier: verifier.value } : {}),
    ...(source.sealed !== undefined ? { sealed: source.sealed } : {}),
  });
}

/** 校验对端消息 */
function readPeerMessage(
  source: Record<string, unknown>,
  type: 'peer-joined' | 'peer-left',
): CollabResult<CollabRelayPeerJoinedMessage | CollabRelayPeerLeftMessage> {
  const roomId = readRoomId(source);
  if (!roomId.ok) {
    return roomId;
  }
  const senderId = readSenderId(source);
  if (!senderId.ok) {
    return senderId;
  }
  if (type === 'peer-left') {
    return collabOk({ v: COLLAB_RELAY_PROTOCOL_VERSION, type, roomId: roomId.value, senderId: senderId.value });
  }
  const role = readRole(source, false);
  if (!role.ok) {
    return role;
  }
  if (!role.value) {
    return collabFail('invalid-field', 'role 不能为空');
  }
  const displayName = readOptionalText(source, 'displayName', 64);
  if (!displayName.ok) {
    return displayName;
  }
  const protocol = readProtocolDescriptor(source);
  if (!protocol.ok) {
    return protocol;
  }
  return collabOk({
    v: COLLAB_RELAY_PROTOCOL_VERSION,
    type,
    roomId: roomId.value,
    senderId: senderId.value,
    role: role.value,
    ...(displayName.value ? { displayName: displayName.value } : {}),
    ...(protocol.value.protocolVersion !== undefined
      ? { protocolVersion: protocol.value.protocolVersion }
      : {}),
    ...(protocol.value.capabilities !== undefined ? { capabilities: protocol.value.capabilities } : {}),
  });
}

/** 校验错误消息 */
function readErrorMessage(source: Record<string, unknown>): CollabResult<CollabRelayErrorMessage> {
  const code = readString(source, 'code', 64);
  if (!code.ok) {
    return code;
  }
  const message = readString(source, 'message', 1024);
  if (!message.ok) {
    return message;
  }
  const roomId = readOptionalText(source, 'roomId', COLLAB_MAX_ROOM_ID_CHARS);
  if (!roomId.ok) {
    return roomId;
  }
  return collabOk({
    v: COLLAB_RELAY_PROTOCOL_VERSION,
    type: 'error',
    code: code.value,
    message: message.value,
    ...(roomId.value ? { roomId: roomId.value } : {}),
  });
}

/** 校验欢迎消息 */
function readWelcomeMessage(source: Record<string, unknown>): CollabResult<CollabRelayWelcomeMessage> {
  const roomId = readRoomId(source);
  if (!roomId.ok) {
    return roomId;
  }
  const role = readRole(source, true);
  if (!role.ok) {
    return role;
  }
  const senderId = readOptionalText(source, 'senderId', COLLAB_RELAY_MAX_SENDER_CHARS);
  if (!senderId.ok) {
    return senderId;
  }
  const protocol = readProtocolDescriptor(source);
  if (!protocol.ok) {
    return protocol;
  }
  return collabOk({
    v: COLLAB_RELAY_PROTOCOL_VERSION,
    type: 'welcome',
    roomId: roomId.value,
    ...(senderId.value ? { senderId: senderId.value } : {}),
    ...(role.value ? { role: role.value } : {}),
    ...(protocol.value.protocolVersion !== undefined
      ? { protocolVersion: protocol.value.protocolVersion }
      : {}),
    ...(protocol.value.capabilities !== undefined ? { capabilities: protocol.value.capabilities } : {}),
  });
}

/** 校验 relay 下行消息 */
export function validateRelayMessage(value: unknown): CollabResult<CollabRelayInbound> {
  if (!isRecord(value)) {
    return collabFail('invalid-frame', 'relay 消息必须是对象');
  }
  const version = readInteger(value, 'v', 0, Number.MAX_SAFE_INTEGER);
  if (!version.ok) {
    return version;
  }
  if (version.value !== COLLAB_RELAY_PROTOCOL_VERSION) {
    return collabFail('unsupported-version', `不支持的 relay 协议版本：${version.value}`);
  }
  switch (value.type) {
    case 'frame':
      return readFrameMessage(value);
    case 'peer-joined':
      return readPeerMessage(value, 'peer-joined');
    case 'peer-left':
      return readPeerMessage(value, 'peer-left');
    case 'welcome':
      return readWelcomeMessage(value);
    case 'error':
      return readErrorMessage(value);
    default:
      return collabFail('invalid-field', `未知 relay 消息类型：${String(value.type)}`);
  }
}

/** 解析已序列化的 relay 下行消息 */
export function parseRelayMessage(raw: string): CollabResult<CollabRelayInbound> {
  if (raw.length > MAX_PAYLOAD_CHARS + 2048) {
    return collabFail('frame-too-large', 'relay 消息超过最大长度');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return collabFail('invalid-frame', 'relay 消息不是合法 JSON');
  }
  return validateRelayMessage(parsed);
}

/** 判断消息是否属于指定房间 */
export function isRelayMessageForRoom(message: CollabRelayInbound, roomId: string): boolean {
  return message.roomId === undefined || message.roomId === roomId;
}

/** 判断消息是否定向给指定接收者（未定向视为广播） */
export function isRelayMessageForSelf(message: CollabRelayInbound, selfId: string): boolean {
  if (message.type !== 'frame') {
    return true;
  }
  return !message.targetId || message.targetId === selfId;
}

/** 构造 relay 帧消息 */
export function buildRelayFrameMessage(input: RelayFrameEnvelopeInput): CollabRelayFrameMessage {
  return {
    v: COLLAB_RELAY_PROTOCOL_VERSION,
    type: 'frame',
    roomId: input.roomId,
    senderId: input.senderId,
    role: input.role,
    payload: input.payload,
    ...(input.targetId ? { targetId: input.targetId } : {}),
    ...(input.sealed ? { sealed: true } : {}),
    ...(input.salt ? { salt: input.salt } : {}),
    ...(input.verifier ? { verifier: input.verifier } : {}),
  };
}

/** 解封并校验 relay 帧载荷 */
export function decodeRelayPayload(message: CollabRelayFrameMessage, key?: Buffer): CollabResult<CollabFrame> {
  if (message.sealed) {
    if (!key) {
      return collabFail('invalid-passphrase', '密封帧缺少房间密钥');
    }
    let opened: unknown;
    try {
      opened = openJson<unknown>(key, message.payload);
    } catch {
      return collabFail('invalid-passphrase', '密封帧解封失败，口令可能不正确');
    }
    return decodeFrame(JSON.stringify(opened));
  }
  return decodeFrame(message.payload);
}

/** 校验帧是否属于当前房间/会话 */
export function validateRelayFrameScope(
  frame: CollabFrame,
  scope: { roomId: string; sessionId?: string },
): CollabResult<true> {
  if ((frame.t === 'welcome' || frame.t === 'hello') && frame.roomId !== scope.roomId) {
    return collabFail('invalid-field', '帧房间号与当前房间不一致');
  }
  if (scope.sessionId && frame.sessionId !== scope.sessionId) {
    return collabFail('invalid-field', '帧会话与当前会话不一致');
  }
  return collabOk(true);
}
