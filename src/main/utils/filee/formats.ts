// info Filee 格式清单解析与查询
// info 优先执行 CLI formats --json 获取真实矩阵，CLI 未装或解析失败时降级内置静态矩阵
// info 传入源文件时按扩展名查询 targets 并求交集，供 UI 精确过滤可选目标格式

import path from 'node:path'

import { FILEE_FORMAT_MATRIX } from '../aiRuntime/mcp/builtins/filee/formatMatrix'
import { resolveFileeCliPath } from './CliManager'
import { buildFormatsArgs } from './cliArgs'
import { runCliProcess } from './cliProcess'
import type { FileeFormatEntry } from './types'

// info 格式查询结果
export interface FileeFormatsResult {
  /** 数据来源：CLI 动态 / 内置静态 */
  source: 'cli' | 'builtin'
  /** 格式清单 */
  formats: FileeFormatEntry[]
  /** 按源文件扩展名求得的可转换目标交集（无源文件时缺省） */
  targets?: string[]
  /** 安装可选引擎后可转换的目标交集（无源文件时缺省） */
  withEngines?: string[]
}

// info 单次格式查询超时
const FORMATS_TIMEOUT_MS = 60_000

// info 源文件扩展名去重上限（防止批量选择触发过多 CLI 调用）
const MAX_SOURCE_EXTENSIONS = 10

// info 解析 formats --json 列表输出
export function parseFormatsListJson(stdout: string): FileeFormatEntry[] | null {
  const parsed = parseJsonObject(stdout)
  if (!parsed || !Array.isArray((parsed as { formats?: unknown }).formats)) {
    return null
  }
  const raw = (parsed as { formats: Array<Record<string, unknown>> }).formats
  const formats = raw
    .filter((item) => typeof item.id === 'string' && Array.isArray(item.extensions))
    .map((item) => mapFormatEntry(item))
  return formats.length > 0 ? formats : null
}

// info 解析 formats <格式> --json 单格式输出（含 targets）
export function parseFormatDetailJson(stdout: string): FileeFormatEntry | null {
  const parsed = parseJsonObject(stdout)
  if (!parsed || typeof (parsed as { id?: unknown }).id !== 'string') {
    return null
  }
  const record = parsed as Record<string, unknown>
  if (!Array.isArray(record.extensions)) {
    return null
  }
  const entry = mapFormatEntry(record)
  if (Array.isArray(record.targets)) {
    entry.targets = record.targets.filter((item): item is string => typeof item === 'string')
  }
  if (Array.isArray(record.withEngines)) {
    entry.withEngines = record.withEngines.filter((item): item is string => typeof item === 'string')
  }
  return entry
}

// info 构建内置静态格式清单（CLI 不可用时降级）
export function buildStaticFormats(): FileeFormatEntry[] {
  const writable = new Set<string>()
  for (const item of FILEE_FORMAT_MATRIX) {
    for (const target of item.targets) {
      writable.add(target)
    }
  }
  return FILEE_FORMAT_MATRIX.map((item) => ({
    id: item.ext,
    name: item.ext.toUpperCase(),
    category: 'other',
    extensions: [item.ext],
    writable: writable.has(item.ext),
  }))
}

// info 查询格式清单（可选按源文件过滤目标）
export async function listFileeFormats(options: { sources?: string[] } = {}): Promise<FileeFormatsResult> {
  const cliPath = resolveFileeCliPath()
  if (!cliPath) {
    return { source: 'builtin', formats: buildStaticFormats() }
  }
  try {
    const listResult = await runCliProcess(cliPath, buildFormatsArgs(), { timeoutMs: FORMATS_TIMEOUT_MS })
    const formats = parseFormatsListJson(listResult.stdout)
    if (!formats) {
      return { source: 'builtin', formats: buildStaticFormats() }
    }
    const extensions = collectSourceExtensions(options.sources)
    if (extensions.length === 0) {
      return { source: 'cli', formats }
    }
    const targetSets: Set<string>[] = []
    const reachableSets: Set<string>[] = []
    for (const ext of extensions) {
      const detailResult = await runCliProcess(cliPath, buildFormatsArgs(ext), { timeoutMs: FORMATS_TIMEOUT_MS })
      const detail = parseFormatDetailJson(detailResult.stdout)
      if (!detail) continue
      const now = new Set(detail.targets ?? [])
      targetSets.push(now)
      reachableSets.push(new Set([...now, ...(detail.withEngines ?? [])]))
    }
    const targets = targetSets.length > 0 ? intersectSets(targetSets) : undefined
    const reachable = reachableSets.length > 0 ? intersectSets(reachableSets) : undefined
    const withEngines =
      targets && reachable ? reachable.filter((item) => !targets.includes(item)) : undefined
    return {
      source: 'cli',
      formats,
      targets,
      withEngines: withEngines && withEngines.length > 0 ? withEngines : undefined,
    }
  } catch {
    return { source: 'builtin', formats: buildStaticFormats() }
  }
}

// info 从源文件路径提取去重扩展名
function collectSourceExtensions(sources: string[] | undefined): string[] {
  if (!sources || sources.length === 0) return []
  const seen = new Set<string>()
  for (const source of sources) {
    const ext = path.extname(source).replace(/^\./, '').toLowerCase()
    if (!ext) continue
    seen.add(ext)
    if (seen.size >= MAX_SOURCE_EXTENSIONS) break
  }
  return [...seen]
}

// info 求多个目标集合的交集（保持首个集合顺序）
function intersectSets(sets: Set<string>[]): string[] {
  const [first, ...rest] = sets
  const result: string[] = []
  for (const item of first) {
    if (rest.every((set) => set.has(item))) {
      result.push(item)
    }
  }
  return result
}

// info 安全解析 JSON 对象
function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

// info 映射格式条目（统一字段与类型收窄）
function mapFormatEntry(record: Record<string, unknown>): FileeFormatEntry {
  return {
    id: String(record.id),
    name: String(record.name ?? record.id),
    category: String(record.category ?? 'other'),
    extensions: (record.extensions as unknown[]).filter((item): item is string => typeof item === 'string'),
    writable: record.writable === true,
  }
}
