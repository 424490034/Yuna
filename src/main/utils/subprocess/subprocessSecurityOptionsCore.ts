// info 子进程安全选项归一化：正整数、环境键集合、允许根目录与认证配置解析

import fs from 'node:fs'
import path from 'node:path'

import { normalizeEnvironmentKey, resolveRealPath } from './subprocessSecurityCore'
import {
  DEFAULT_MAX_REQUEST_ID_LENGTH,
  DEFAULT_SUBPROCESS_AUTH_TIMEOUT_MS,
  DEFAULT_SUBPROCESS_MESSAGE_BYTES,
  FORBIDDEN_ENVIRONMENT_KEYS,
  SubprocessSecurityError,
  type SubprocessSecurityOptions,
} from './subprocessSecurityTypes'

/** 归一化后的安全配置 */
export interface ResolvedSecurityOptions {
  /** 是否启用安全校验 */
  enabled: boolean
  /** 环境变量允许列表 */
  envAllowlist: ReadonlySet<string> | undefined
  /** 环境变量拒绝列表 */
  envDenylist: ReadonlySet<string>
  /** 允许的工作目录根集合 */
  allowedCwdRoots: readonly string[]
  /** 是否要求工作目录存在 */
  requireCwdExists: boolean
  /** 消息字节上限 */
  maxMessageBytes: number
  /** 认证令牌 */
  authToken: string | undefined
  /** 是否要求认证握手 */
  requireAuth: boolean
  /** 是否拒绝 Shell 元字符 */
  rejectShellMetacharacters: boolean
  /** 请求 id 最大长度 */
  maxRequestIdLength: number
  /** 是否启用进程树终止 */
  terminateTree: boolean
  /** 认证握手超时毫秒 */
  handshakeTimeoutMs: number
}

/** 抛出配置错误 */
function failOption(field: string, message: string): never {
  throw new SubprocessSecurityError('invalid-options', field, message)
}

/** 解析正整数配置 */
function resolvePositiveInteger(
  value: number | undefined,
  fallback: number,
  field: string,
): number {
  if (value === undefined) {
    return fallback
  }
  if (!Number.isInteger(value) || value <= 0) {
    failOption(field, `${field} 必须是正整数`)
  }
  return value
}

/** 归一化字符串集合 */
function resolveKeySet(values: readonly string[], field: string): ReadonlySet<string> {
  const result = new Set<string>()
  for (const value of values) {
    if (typeof value !== 'string' || value.length === 0) {
      failOption(field, `${field} 必须是非空字符串数组`)
    }
    result.add(normalizeEnvironmentKey(value))
  }
  return result
}

/** 解析并校验允许根目录 */
function resolveRoots(values: readonly string[]): readonly string[] {
  const roots: string[] = []
  for (const value of values) {
    if (typeof value !== 'string' || value.length === 0) {
      failOption('allowedCwdRoots', '允许根目录必须是非空字符串数组')
    }
    const absolute = path.resolve(value)
    let stats: fs.Stats
    try {
      stats = fs.statSync(absolute)
    } catch {
      failOption('allowedCwdRoots', `允许根目录不存在：${value}`)
    }
    if (!stats.isDirectory()) {
      failOption('allowedCwdRoots', `允许根目录不是目录：${value}`)
    }
    roots.push(resolveRealPath(absolute))
  }
  return roots
}

/** 解析安全配置 */
export function resolveSecurityOptions(
  options?: SubprocessSecurityOptions,
): ResolvedSecurityOptions {
  const forbidden = resolveKeySet(FORBIDDEN_ENVIRONMENT_KEYS, 'envDenylist')
  if (!options) {
    return {
      enabled: false,
      envAllowlist: undefined,
      envDenylist: forbidden,
      allowedCwdRoots: [],
      requireCwdExists: false,
      maxMessageBytes: DEFAULT_SUBPROCESS_MESSAGE_BYTES,
      authToken: undefined,
      requireAuth: false,
      rejectShellMetacharacters: false,
      maxRequestIdLength: DEFAULT_MAX_REQUEST_ID_LENGTH,
      terminateTree: false,
      handshakeTimeoutMs: DEFAULT_SUBPROCESS_AUTH_TIMEOUT_MS,
    }
  }
  const envDenylist = new Set(forbidden)
  for (const key of options.envDenylist ?? []) {
    if (typeof key !== 'string' || key.length === 0) {
      failOption('envDenylist', '环境变量拒绝列表必须是非空字符串数组')
    }
    envDenylist.add(normalizeEnvironmentKey(key))
  }
  const token = options.authToken
  if (token !== undefined && (typeof token !== 'string' || token.length === 0)) {
    failOption('authToken', '认证令牌必须是非空字符串')
  }
  const requireAuth = options.requireAuth ?? token !== undefined
  if (requireAuth && token === undefined) {
    failOption('authToken', '启用认证时必须提供认证令牌')
  }
  return {
    enabled: true,
    envAllowlist:
      options.envAllowlist === undefined
        ? undefined
        : resolveKeySet(options.envAllowlist, 'envAllowlist'),
    envDenylist,
    allowedCwdRoots:
      options.allowedCwdRoots === undefined ? [] : resolveRoots(options.allowedCwdRoots),
    requireCwdExists: options.requireCwdExists ?? true,
    maxMessageBytes: resolvePositiveInteger(
      options.maxMessageBytes,
      DEFAULT_SUBPROCESS_MESSAGE_BYTES,
      'maxMessageBytes',
    ),
    authToken: token,
    requireAuth,
    rejectShellMetacharacters: options.rejectShellMetacharacters ?? true,
    maxRequestIdLength: resolvePositiveInteger(
      options.maxRequestIdLength,
      DEFAULT_MAX_REQUEST_ID_LENGTH,
      'maxRequestIdLength',
    ),
    terminateTree: options.terminateTree ?? true,
    handshakeTimeoutMs: resolvePositiveInteger(
      options.handshakeTimeoutMs,
      DEFAULT_SUBPROCESS_AUTH_TIMEOUT_MS,
      'handshakeTimeoutMs',
    ),
  }
}
