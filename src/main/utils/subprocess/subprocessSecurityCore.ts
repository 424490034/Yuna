// info 子进程安全核心：环境过滤、目录约束、消息字节、请求 id、Shell 注入与进程树终止

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import {
  DEFAULT_MAX_REQUEST_ID_LENGTH,
  SubprocessSecurityError,
  type ProcessTreeTerminationInput,
  type WorkingDirectoryValidationInput,
} from './subprocessSecurityTypes'

export {
  DEFAULT_MAX_REQUEST_ID_LENGTH,
  DEFAULT_SUBPROCESS_AUTH_TIMEOUT_MS,
  DEFAULT_SUBPROCESS_MESSAGE_BYTES,
  FORBIDDEN_ENVIRONMENT_KEYS,
  SubprocessSecurityError,
} from './subprocessSecurityTypes'
export type {
  ProcessTreeTerminationInput,
  SpawnValidationInput,
  SubprocessSecurityErrorCode,
  SubprocessSecurityOptions,
  WorkingDirectoryValidationInput,
} from './subprocessSecurityTypes'

/** 禁止出现在命令与参数中的 Shell 元字符 */
const SHELL_METACHARACTER = /[;|&`$<>\r\n\0]/u

/** 请求 id 允许的字符 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]+$/u

/** 平台相关环境变量名归一化 */
export function normalizeEnvironmentKey(key: string): string {
  return process.platform === 'win32' ? key.toLowerCase() : key
}

/** 路径比较归一化 */
function normalizePathForCompare(value: string): string {
  const resolved = path.resolve(value)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** 读取真实路径（失败时回退到绝对路径） */
export function resolveRealPath(value: string): string {
  try {
    return fs.realpathSync(value)
  } catch {
    return path.resolve(value)
  }
}

/** 判断目标路径是否位于根目录内 */
export function isPathWithinRoot(root: string, target: string): boolean {
  const relative = path.relative(
    normalizePathForCompare(root),
    normalizePathForCompare(target),
  )
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/** 断言工作目录存在且位于允许根目录内 */
export function assertWorkingDirectory(input: WorkingDirectoryValidationInput): void {
  const { cwd } = input
  const roots = input.allowedRoots ?? []
  const requireExists = input.requireExists ?? true
  if (typeof cwd !== 'string' || cwd.length === 0) {
    throw new SubprocessSecurityError('invalid-cwd', 'cwd', '工作目录必须是非空字符串')
  }
  if (!path.isAbsolute(cwd)) {
    throw new SubprocessSecurityError('invalid-cwd', 'cwd', '工作目录必须是绝对路径')
  }
  if (!requireExists && roots.length === 0) {
    return
  }
  let stats: fs.Stats
  try {
    stats = fs.statSync(cwd)
  } catch {
    throw new SubprocessSecurityError('cwd-missing', 'cwd', `工作目录不存在：${cwd}`)
  }
  if (!stats.isDirectory()) {
    throw new SubprocessSecurityError('cwd-missing', 'cwd', `工作目录不是目录：${cwd}`)
  }
  if (roots.length === 0) {
    return
  }
  const realCwd = resolveRealPath(cwd)
  const allowed = roots.some((root) => isPathWithinRoot(resolveRealPath(root), realCwd))
  if (!allowed) {
    throw new SubprocessSecurityError(
      'cwd-outside-roots',
      'cwd',
      `工作目录越出允许根目录：${cwd}`,
    )
  }
}

/** 按允许/拒绝列表过滤环境变量 */
export function filterProcessEnvironment(
  env: Record<string, string | undefined>,
  allowlist?: ReadonlySet<string>,
  denylist?: ReadonlySet<string>,
): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(env)) {
    const normalized = normalizeEnvironmentKey(key)
    if (allowlist && !allowlist.has(normalized)) {
      continue
    }
    if (denylist && denylist.has(normalized)) {
      continue
    }
    result[key] = value
  }
  return result
}

/** 断言消息文本不超过字节上限 */
export function assertMessageBytes(label: string, text: string, maxBytes: number): void {
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new SubprocessSecurityError(
      'message-too-large',
      label,
      `${label} 超过字节上限（${maxBytes}）`,
    )
  }
}

/** 断言请求 id 合法 */
export function assertRequestIdValue(
  id: string,
  maxLength = DEFAULT_MAX_REQUEST_ID_LENGTH,
): void {
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    id.length > maxLength ||
    !REQUEST_ID_PATTERN.test(id)
  ) {
    throw new SubprocessSecurityError(
      'invalid-request-id',
      'id',
      `请求 id 非法：${String(id)}`,
    )
  }
}

/** 断言文本不包含 Shell 元字符 */
export function assertNoShellMetacharacters(value: string, field: string): void {
  if (typeof value !== 'string' || SHELL_METACHARACTER.test(value)) {
    throw new SubprocessSecurityError(
      'shell-injection',
      field,
      `${field} 包含不允许的 Shell 元字符`,
    )
  }
}

/** 调用 taskkill 终止 Windows 进程树 */
function runTaskkill(pid: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    execFile(
      'taskkill',
      ['/pid', String(pid), '/T', '/F'],
      { windowsHide: true },
      (error) => resolve(error === null),
    )
  })
}

/** 安全终止进程树（可用时连同子进程一并清理） */
export async function terminateProcessTree(
  input: ProcessTreeTerminationInput,
): Promise<void> {
  const { pid, signal, detachedGroup, fallback } = input
  if (pid === undefined) {
    fallback(signal)
    return
  }
  if (process.platform === 'win32') {
    const killed = await runTaskkill(pid)
    if (!killed) {
      fallback(signal)
    }
    return
  }
  if (detachedGroup) {
    try {
      process.kill(-pid, signal)
      return
    } catch {
      // 进程组已消失时回退到顶层进程
    }
  }
  try {
    process.kill(pid, signal)
  } catch {
    fallback(signal)
  }
}
