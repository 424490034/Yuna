/**
 * 协作帧字段读取与基础边界校验。
 */
import {
  COLLAB_MAX_SESSION_ID_CHARS,
  collabFail,
  collabOk,
  type CollabEntry,
  type CollabResult,
  type CollabShareScope,
} from './types';
import { isSupportedProtocolVersion } from './protocolVersionCore';

/** 房间标识字符集 */
export const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** 摘要字符集 */
export const DIGEST_PATTERN = /^[0-9a-f]+$/;

/** 写令牌字符集（不含空白，避免日志与命令行回显污染） */
export const WRITE_TOKEN_PATTERN = /^[A-Za-z0-9_.-]+$/;

/** 追问标识字符集 */
export const FOLLOW_UP_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** 判断值是否为普通对象 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取必填字符串并校验长度 */
export function readString(
  source: Record<string, unknown>,
  key: string,
  maxChars: number,
  allowEmpty = false,
): CollabResult<string> {
  const value = source[key];
  if (typeof value !== 'string') {
    return collabFail('invalid-field', `${key} 必须是字符串`);
  }
  if (!allowEmpty && value.length === 0) {
    return collabFail('invalid-field', `${key} 不能为空`);
  }
  if (value.length > maxChars) {
    return collabFail('invalid-field', `${key} 超过最大长度`);
  }
  return collabOk(value);
}

/** 读取整数并校验区间 */
export function readInteger(
  source: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): CollabResult<number> {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return collabFail('invalid-field', `${key} 不是合法整数`);
  }
  return collabOk(value);
}

/** 读取布尔值 */
export function readBoolean(source: Record<string, unknown>, key: string): CollabResult<boolean> {
  const value = source[key];
  if (typeof value !== 'boolean') {
    return collabFail('invalid-field', `${key} 必须是布尔值`);
  }
  return collabOk(value);
}

/** 读取共享范围 */
export function readScope(source: Record<string, unknown>, key: string): CollabResult<CollabShareScope> {
  const value = source[key];
  if (value !== 'session' && value !== 'room') {
    return collabFail('invalid-field', `${key} 不是合法共享范围`);
  }
  return collabOk(value);
}

/** 校验会话条目是否为可序列化对象 */
export function readEntry(value: unknown): CollabResult<CollabEntry> {
  if (!isRecord(value)) {
    return collabFail('invalid-field', 'entry 必须是对象');
  }
  try {
    JSON.stringify(value);
  } catch {
    return collabFail('invalid-field', 'entry 不可序列化');
  }
  return collabOk(value);
}

/** 校验帧公共字段 */
export function readBase(
  source: Record<string, unknown>,
): CollabResult<{ sessionId: string; seq: number }> {
  const version = readInteger(source, 'v', 0, Number.MAX_SAFE_INTEGER);
  if (!version.ok) {
    return version;
  }
  // info 接受 v1/v3 帧；v3 专属帧类型会在帧体校验时再校验版本门槛
  if (!isSupportedProtocolVersion(version.value)) {
    return collabFail('unsupported-version', `不支持的协议版本：${version.value}`);
  }
  const sessionId = readString(source, 'sessionId', COLLAB_MAX_SESSION_ID_CHARS);
  if (!sessionId.ok) {
    return sessionId;
  }
  const seq = readInteger(source, 'seq', 0, Number.MAX_SAFE_INTEGER);
  if (!seq.ok) {
    return seq;
  }
  return collabOk({ sessionId: sessionId.value, seq: seq.value });
}
