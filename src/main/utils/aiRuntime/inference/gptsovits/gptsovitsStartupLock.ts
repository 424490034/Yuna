// info GPT-SoVITS 启动锁
// info 跨应用重启识别仍在启动的服务进程，避免重复拉起 Python

import fs from 'node:fs'
import path from 'node:path'

import { resolveGptSovitsDataDir } from './gptsovitsSettings'

/** 启动锁文件名 */
const STARTUP_LOCK_NAME = 'server.starting.json'

/** 启动锁过期时间（毫秒） */
export const STARTUP_LOCK_STALE_MS = 25 * 60_000

/** 启动锁内容 */
export interface GptSovitsStartupLock {
  /** 服务进程 PID */
  pid: number
  /** 写入时间 */
  startedAt: number
  /** 服务端口 */
  port: number
  /** 服务脚本路径 */
  serverScript: string
}

/** 启动锁路径 */
function lockPath(): string {
  return path.join(resolveGptSovitsDataDir(), STARTUP_LOCK_NAME)
}

/** 判断 PID 是否存活（权限不足视为存活） */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** 读取启动锁（缺失或非法返回 null） */
export function readGptSovitsStartupLock(): GptSovitsStartupLock | null {
  try {
    const raw = fs.readFileSync(lockPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<GptSovitsStartupLock>
    if (
      typeof parsed.pid !== 'number' ||
      parsed.pid <= 0 ||
      typeof parsed.startedAt !== 'number' ||
      typeof parsed.port !== 'number' ||
      typeof parsed.serverScript !== 'string'
    ) {
      return null
    }
    return {
      pid: parsed.pid,
      startedAt: parsed.startedAt,
      port: parsed.port,
      serverScript: parsed.serverScript,
    }
  } catch {
    return null
  }
}

/** 写入启动锁（失败返回 false，不阻断启动） */
export function writeGptSovitsStartupLock(input: {
  pid: number
  port: number
  serverScript: string
}): boolean {
  try {
    const file = lockPath()
    /** 临时文件路径（原子写入，避免其它进程读到半截 JSON） */
    const temp = `${file}.tmp`
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
      temp,
      JSON.stringify({ ...input, startedAt: Date.now() }, null, 2),
      'utf8',
    )
    fs.renameSync(temp, file)
    return true
  } catch {
    return false
  }
}

/** 清理启动锁（仅清理归属指定 PID 的锁） */
export function clearGptSovitsStartupLock(pid: number): void {
  const current = readGptSovitsStartupLock()
  if (!current || current.pid !== pid) {
    return
  }
  try {
    fs.rmSync(lockPath(), { force: true })
  } catch {
    // info 锁文件可能已被清理
  }
}

/** 判断启动锁是否过期 */
export function isGptSovitsStartupLockStale(
  lock: GptSovitsStartupLock,
  now = Date.now(),
): boolean {
  return lock.startedAt <= 0 || now - lock.startedAt > STARTUP_LOCK_STALE_MS
}