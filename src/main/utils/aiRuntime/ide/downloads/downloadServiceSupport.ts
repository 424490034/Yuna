// info 下载服务内部工具：状态判定、配置归一化、URL/路径校验与快照复制

import path from 'node:path'

import { DownloadError } from './downloadQueueCore'
import {
  DownloadServiceError,
  type DownloadServiceFailure,
  type DownloadServiceStatus,
  type DownloadStatusRecord,
} from './downloadServiceTypes'

/** 判断状态是否已结束 */
export function isTerminal(status: DownloadServiceStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

/** 归一化正整数配置（非法时回退缺省值） */
export function normalizePositive(
  value: number | undefined,
  fallback: number,
  allowZero = false,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback
  }
  /** 允许的最小值 */
  const minimum = allowZero ? 0 : 1
  return Math.max(minimum, Math.floor(value))
}

/** 校验并返回 HTTP(S) URL */
export function validateUrl(value: unknown, id: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DownloadServiceError('invalid-task', '下载 URL 不能为空', id)
  }
  /** 解析后的 URL */
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new DownloadServiceError('invalid-task', `下载 URL 非法：${value}`, id)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new DownloadServiceError('invalid-task', `仅支持 HTTP(S) 下载：${parsed.protocol}`, id)
  }
  return value
}

/** 将目标路径限制在根目录内并返回绝对路径 */
export function resolveScopedPath(rootDir: string, destPath: unknown, id: string): string {
  if (typeof destPath !== 'string' || destPath.trim() === '') {
    throw new DownloadServiceError('invalid-task', '目标路径不能为空', id)
  }
  /** 规范化后的目标路径 */
  const target = path.isAbsolute(destPath) ? path.resolve(destPath) : path.resolve(rootDir, destPath)
  /** 目标相对根目录的路径 */
  const relative = path.relative(rootDir, target)
  /** 是否越出根目录 */
  const outside =
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  if (outside) {
    throw new DownloadServiceError('path-escape', `目标路径越界：${destPath}`, id)
  }
  return target
}

/** 将任意异常归一化为失败快照 */
export function toFailure(error: unknown, id: string): DownloadServiceFailure {
  if (error instanceof DownloadError) {
    return { id, code: error.code, message: error.message }
  }
  /** 归一化错误说明 */
  const message = error instanceof Error ? error.message : String(error)
  return { id, code: 'network-error', message }
}

/** 复制任务快照，避免调用方修改内部状态 */
export function toSnapshot(record: DownloadStatusRecord): DownloadStatusRecord {
  return {
    ...record,
    result: record.result ? { ...record.result } : undefined,
    failure: record.failure ? { ...record.failure } : undefined,
  }
}
