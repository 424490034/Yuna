/**
 * 启动域 PTY 输入校验 — 门禁、会话、提供方、目录、尺寸、写入量、归属与失败映射。
 */

import {
  MAX_TERMINAL_PTY_DIMENSION,
  MIN_TERMINAL_PTY_COLS,
  MIN_TERMINAL_PTY_ROWS,
} from '../../../../aiRuntime/ide/launch/terminalPtyTypes';
import type {
  TerminalPtyServiceFailure,
  TerminalPtySessionSnapshot,
} from '../../../../aiRuntime/ide/launch/terminalPtyServiceTypes';
import {
  readOptionalBoolean,
  readOptionalString,
} from './support';
import { Phase7RuntimeDomainError } from './types';
import { readWriteAllowedRoots, readWriteCwd } from './writePathSupport';

/** 单次写入字节上限 */
export const PTY_WRITE_MAX_BYTES = 64 * 1024;

/** 输出读取默认字符数 */
export const PTY_OUTPUT_DEFAULT_CHARS = 16 * 1024;

/** 输出读取字符上限 */
export const PTY_OUTPUT_MAX_CHARS = 256 * 1024;

/** 默认最大并发会话数 */
export const PTY_MAX_SESSIONS = 4;

/** 默认归属标识 */
export const PTY_DEFAULT_OWNER = 'phase7';

/** 最小列数 */
export const PTY_MIN_COLS = MIN_TERMINAL_PTY_COLS;

/** 最小行数 */
export const PTY_MIN_ROWS = MIN_TERMINAL_PTY_ROWS;

/** 最大终端尺寸 */
export const PTY_MAX_DIMENSION = MAX_TERMINAL_PTY_DIMENSION;

/** 会话标识格式 */
const PTY_SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

/** 提供方标识格式 */
const PTY_PROVIDER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/** 归属标识格式 */
const PTY_OWNER_PATTERN = /^[A-Za-z0-9._:@-]{1,64}$/;

/** 抛出拒绝错误 */
function deny(message: string): never {
  throw new Phase7RuntimeDomainError('denied', message);
}

/** 抛出负载错误 */
function invalid(message: string): never {
  throw new Phase7RuntimeDomainError('invalid-payload', message);
}

/** 断言 PTY 动作已显式启用 */
export function assertPtyEnabled(payload: Record<string, unknown>): void {
  if (readOptionalBoolean(payload, 'enabled') !== true) {
    throw new Phase7RuntimeDomainError('disabled', 'pty actions require explicit enable');
  }
}

/** 读取并校验可选的会话标识 */
function readSessionId(payload: Record<string, unknown>): string | undefined {
  /** 原始会话标识 */
  const sessionId = readOptionalString(payload, 'sessionId');
  if (sessionId !== undefined && !PTY_SESSION_ID_PATTERN.test(sessionId)) {
    invalid('sessionId contains unsupported characters');
  }
  return sessionId;
}

/** 读取可选的会话标识 */
export function readOptionalPtySessionId(
  payload: Record<string, unknown>,
): string | undefined {
  return readSessionId(payload);
}

/** 读取必填的会话标识 */
export function readRequiredPtySessionId(payload: Record<string, unknown>): string {
  /** 已校验的会话标识 */
  const sessionId = readSessionId(payload);
  if (sessionId === undefined) {
    invalid('sessionId is required');
  }
  return sessionId;
}

/** 读取并校验提供方标识 */
export function readPtyProvider(
  payload: Record<string, unknown>,
  allowedProviders: readonly string[],
): string | undefined {
  /** 原始提供方标识 */
  const providerId = readOptionalString(payload, 'providerId');
  if (providerId === undefined) {
    return undefined;
  }
  if (!PTY_PROVIDER_PATTERN.test(providerId)) {
    invalid('providerId contains unsupported characters');
  }
  if (!allowedProviders.includes(providerId)) {
    deny(`provider is not allowed: ${providerId}`);
  }
  return providerId;
}

/** 读取并校验归属标识 */
export function readPtyOwner(
  payload: Record<string, unknown>,
  fallback: string,
): string {
  /** 生效归属标识 */
  const owner = readOptionalString(payload, 'owner') ?? fallback;
  if (!PTY_OWNER_PATTERN.test(owner)) {
    invalid('owner contains unsupported characters');
  }
  return owner;
}

/** 读取并校验启动工作目录 */
export function readPtyStartCwd(payload: Record<string, unknown>): string {
  /** 允许根目录 */
  const roots = readWriteAllowedRoots(payload);
  return readWriteCwd(payload, roots);
}

/** 终端尺寸读取输入 */
export interface PtyDimensionInput {
  /** 请求负载 */
  payload: Record<string, unknown>;
  /** 字段名 */
  key: string;
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
}

/** 读取并校验可选终端尺寸 */
export function readPtyDimension(input: PtyDimensionInput): number | undefined {
  /** 原始尺寸值 */
  const value = input.payload[input.key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (
    typeof value !== 'number'
    || !Number.isInteger(value)
    || value < input.min
    || value > input.max
  ) {
    invalid(`${input.key} must be an integer between ${input.min} and ${input.max}`);
  }
  return value;
}

/** 读取必填终端尺寸 */
export function readRequiredPtyDimension(input: PtyDimensionInput): number {
  /** 已校验的尺寸值 */
  const value = readPtyDimension(input);
  if (value === undefined) {
    invalid(`${input.key} is required`);
  }
  return value;
}

/** 读取并校验写入数据 */
export function readPtyData(payload: Record<string, unknown>): string {
  /** 原始写入数据 */
  const data = payload.data;
  if (typeof data !== 'string') {
    invalid('data must be a string');
  }
  /** 写入字节数 */
  const bytes = Buffer.byteLength(data, 'utf8');
  if (bytes > PTY_WRITE_MAX_BYTES) {
    deny(`data exceeds the limit of ${PTY_WRITE_MAX_BYTES} bytes`);
  }
  return data;
}

/** 读取输出读取字符上限 */
export function readPtyOutputChars(payload: Record<string, unknown>): number {
  return readPtyDimension({
    payload,
    key: 'maxChars',
    min: 1,
    max: PTY_OUTPUT_MAX_CHARS,
  }) ?? PTY_OUTPUT_DEFAULT_CHARS;
}

/** 断言会话归属与调用方一致 */
export function assertPtyOwner(
  snapshot: TerminalPtySessionSnapshot,
  owner: string,
): void {
  if (snapshot.ownerId !== owner) {
    deny(`pty session owner mismatch: ${snapshot.sessionId}`);
  }
}

/** 把 PTY 服务失败映射为结构化失败 */
export function mapPtyFailure(
  failure: TerminalPtyServiceFailure,
): Phase7RuntimeDomainError {
  switch (failure.code) {
    case 'invalid-request':
    case 'duplicate-session':
    case 'unknown-session':
      return new Phase7RuntimeDomainError('invalid-payload', failure.message);
    case 'unknown-provider':
    case 'provider-unavailable':
    case 'invalid-cwd':
    case 'security-rejected':
    case 'max-sessions':
      return new Phase7RuntimeDomainError('denied', failure.message);
    case 'stop-timeout':
    case 'spawn-failed':
    case 'closed':
      return new Phase7RuntimeDomainError('domain-error', failure.message);
    default:
      return new Phase7RuntimeDomainError('domain-error', failure.message);
  }
}
