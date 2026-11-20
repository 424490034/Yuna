// info 终端启动辅助：PATH 目录收集、可执行文件探测、工作目录校验与环境变量读取

import fs from 'node:fs'
import path from 'node:path'

import type {
  TerminalCwdValidation,
  TerminalPlatform,
  TerminalProviderUnavailableReason,
} from './terminalLaunchTypes'

/** Windows 缺省可执行扩展名 */
const DEFAULT_WINDOWS_EXTENSIONS = ['.exe', '.cmd', '.bat', '.com'] as const

/** 可执行文件查询选项 */
export interface ExecutableLookupOptions {
  /** 目标平台分类 */
  platform: TerminalPlatform
  /** 用于 PATH/PATHEXT 查询的环境变量 */
  env: NodeJS.ProcessEnv
  /** 追加的显式搜索目录 */
  searchDirs?: readonly string[]
}

/** 可执行文件查询结果 */
export interface ExecutableLookup {
  /** 绝对可执行路径 */
  executable: string | null
  /** 失败原因 */
  reason?: TerminalProviderUnavailableReason
  /** 可读说明 */
  detail: string
}

// 按平台读取环境变量（Windows 忽略大小写）
function readEnvironmentValue(
  env: NodeJS.ProcessEnv,
  key: string,
  platform: TerminalPlatform,
): string | undefined {
  if (platform !== 'win32') {
    return env[key]
  }
  // 命中的环境变量键
  const matchedKey = Object.keys(env).find((item) => item.toUpperCase() === key.toUpperCase())
  return matchedKey === undefined ? undefined : env[matchedKey]
}

// 展开 Windows 可执行文件名候选
function expandExecutableNames(name: string, options: ExecutableLookupOptions): string[] {
  if (path.extname(name) !== '') {
    return [name]
  }
  if (options.platform !== 'win32') {
    return [name]
  }
  // PATHEXT 环境变量值
  const pathExt = readEnvironmentValue(options.env, 'PATHEXT', options.platform)
  // 生效的扩展名列表
  const extensions =
    pathExt !== undefined && pathExt.trim().length > 0
      ? pathExt.split(';').filter((item) => item.trim().length > 0)
      : [...DEFAULT_WINDOWS_EXTENSIONS]
  return [name, ...extensions.map((extension) => `${name}${extension.toLowerCase()}`)]
}

// 收集去重后的搜索目录（显式目录优先）
export function collectSearchDirectories(options: ExecutableLookupOptions): string[] {
  // 待处理目录
  const candidates: string[] = []
  for (const item of options.searchDirs ?? []) {
    if (item.trim().length > 0) {
      candidates.push(item)
    }
  }
  // PATH 环境变量值
  const pathValue = readEnvironmentValue(options.env, 'PATH', options.platform)
  if (pathValue !== undefined) {
    for (const item of pathValue.split(path.delimiter)) {
      if (item.length > 0) {
        candidates.push(item)
      }
    }
  }
  // 已出现目录集合
  const seen = new Set<string>()
  // 去重后的目录列表
  const directories: string[] = []
  for (const directory of candidates) {
    // 去重键（Windows 忽略大小写）
    const key = options.platform === 'win32' ? directory.toLowerCase() : directory
    if (!seen.has(key)) {
      seen.add(key)
      directories.push(directory)
    }
  }
  return directories
}

// 检查单个候选路径是否可执行
function inspectCandidate(candidate: string, platform: TerminalPlatform): ExecutableLookup {
  // 文件状态
  let stats: fs.Stats
  try {
    stats = fs.statSync(candidate)
  } catch {
    return {
      executable: null,
      reason: 'executable-not-found',
      detail: `可执行文件不存在：${candidate}`,
    }
  }
  if (!stats.isFile()) {
    return {
      executable: null,
      reason: 'executable-not-found',
      detail: `候选路径不是文件：${candidate}`,
    }
  }
  if (platform === 'posix') {
    try {
      fs.accessSync(candidate, fs.constants.X_OK)
    } catch {
      return {
        executable: null,
        reason: 'executable-not-executable',
        detail: `文件没有执行权限：${candidate}`,
      }
    }
  }
  return { executable: path.resolve(candidate), detail: `已找到可执行文件：${candidate}` }
}

// 在搜索目录中查询可执行文件
export function lookupExecutable(
  name: string,
  options: ExecutableLookupOptions,
): ExecutableLookup {
  if (name.trim().length === 0) {
    return { executable: null, reason: 'executable-not-found', detail: '可执行文件名不能为空' }
  }
  if (path.isAbsolute(name)) {
    return inspectCandidate(name, options.platform)
  }
  // 候选文件名
  const names = expandExecutableNames(name, options)
  // 搜索目录
  const directories = collectSearchDirectories(options)
  // 最近一次文件级失败
  let lastFailure: ExecutableLookup | undefined
  for (const directory of directories) {
    for (const candidateName of names) {
      // 当前候选路径
      const candidate = path.join(directory, candidateName)
      // 当前候选检查结果
      const result = inspectCandidate(candidate, options.platform)
      if (result.executable !== null) {
        return result
      }
      lastFailure = result
    }
  }
  if (lastFailure?.reason === 'executable-not-executable') {
    return lastFailure
  }
  return {
    executable: null,
    reason: 'executable-not-found',
    detail: `未在 ${directories.length} 个搜索目录中找到：${names.join('、')}`,
  }
}

// 校验工作目录必须是存在的绝对目录
export function validateTerminalCwd(raw: unknown): TerminalCwdValidation {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { valid: false, cwd: null, reason: 'cwd-invalid', detail: '工作目录必须是非空字符串' }
  }
  if (raw.includes('\0') || !path.isAbsolute(raw)) {
    return { valid: false, cwd: null, reason: 'cwd-invalid', detail: '工作目录必须是绝对路径' }
  }
  // 工作目录文件状态
  let stats: fs.Stats
  try {
    stats = fs.statSync(raw)
  } catch {
    return { valid: false, cwd: null, reason: 'cwd-missing', detail: `工作目录不存在：${raw}` }
  }
  if (!stats.isDirectory()) {
    return {
      valid: false,
      cwd: null,
      reason: 'cwd-not-directory',
      detail: `工作目录不是目录：${raw}`,
    }
  }
  return { valid: true, cwd: path.normalize(raw), detail: `工作目录有效：${raw}` }
}
