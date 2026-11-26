// info Filee 引擎输出解析
// info 解析 engines --json 清单与安装流逐行 JSON 事件，供 EngineManager 消费

import type {
  FileeEngineInfo,
  FileeEngineInstallProgress,
} from './types'

// info 引擎流事件类型
export type FileeEngineStreamEvent =
  | { type: 'progress'; progress: FileeEngineInstallProgress }
  | { type: 'installed'; version?: string }
  | { type: 'removed' }
  | { type: 'failed'; message?: string }
  | { type: 'cancelled'; message?: string }

// info 解析引擎清单 JSON
export function parseEngineListJson(
  stdout: string,
): { platform?: string; engines: FileeEngineInfo[] } | null {
  try {
    const parsed: unknown = JSON.parse(stdout)
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (!Array.isArray(record.engines)) return null
    const engines = (record.engines as Array<Record<string, unknown>>)
      .filter((item) => typeof item.id === 'string')
      .map((item) => mapEngine(item))
    return {
      platform: typeof record.platform === 'string' ? record.platform : undefined,
      engines,
    }
  } catch {
    return null
  }
}

// info 解析引擎流单行 JSON（stderr 进度 / stdout 终态）
export function parseEngineStreamLine(line: string): FileeEngineStreamEvent | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as Record<string, unknown>
  if (record.state === 'installed') {
    return { type: 'installed', version: typeof record.version === 'string' ? record.version : undefined }
  }
  if (record.state === 'removed') {
    return { type: 'removed' }
  }
  if (
    record.state === 'failed' ||
    record.state === 'cancelled' ||
    record.state === 'canceled'
  ) {
    // info CLI 终态错误写在 error 字段，部分场景使用 reason
    const message =
      typeof record.error === 'string'
        ? record.error
        : typeof record.reason === 'string'
          ? record.reason
          : undefined
    return {
      type: record.state === 'failed' ? 'failed' : 'cancelled',
      ...(message ? { message } : {}),
    }
  }
  if (record.stage === 'downloading' || record.stage === 'unpacking') {
    const engineId = typeof record.id === 'string' ? record.id : String(record.component ?? '')
    if (!engineId) return null
    return {
      type: 'progress',
      progress: {
        engineId,
        stage: record.stage,
        fraction: toFiniteNumber(record.fraction),
        bytesDone: toFiniteNumber(record.bytesDone),
        bytesTotal: toFiniteNumber(record.bytesTotal),
      },
    }
  }
  return null
}

// info 数字字段安全转换
function toFiniteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

// info 映射引擎条目
function mapEngine(record: Record<string, unknown>): FileeEngineInfo {
  const status = record.status === 'installed' || record.status === 'owncopy' ? record.status : 'notinstalled'
  return {
    id: String(record.id),
    status,
    version: String(record.version ?? ''),
    downloadable: record.downloadable === true,
    downloadSize: toFiniteNumber(record.downloadSize),
    installedSize: toFiniteNumber(record.installedSize),
    converters: Array.isArray(record.converters)
      ? record.converters.filter((item): item is string => typeof item === 'string')
      : [],
  }
}
