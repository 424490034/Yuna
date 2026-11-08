// info 桌面拖入转换的纯逻辑
// info 负责源扩展名提取、格式过滤/回退与分类分组

import type { FileeFormatEntry } from '../../../../../../../shared/types/filee'

// info 从路径提取扩展名（小写无点；文件夹返回空串）
export function pathExtension(filePath: string): string {
  const base = filePath.replace(/\\/g, '/').split('/').pop() ?? ''
  const index = base.lastIndexOf('.')
  return index > 0 ? base.slice(index + 1).toLowerCase() : ''
}

// info 汇总源文件扩展名（去重，忽略无扩展名条目）
export function collectSourceExtensions(paths: string[]): string[] {
  const seen = new Set<string>()
  for (const item of paths) {
    const ext = pathExtension(item)
    if (ext) seen.add(ext)
  }
  return [...seen]
}

// info 菜单格式筛选结果
export interface PickedMenuFormats {
  /** 展示的格式条目 */
  items: FileeFormatEntry[]
  /** 是否回退全量格式 */
  fallbackAll: boolean
  /** 需要安装可选引擎后才能使用的格式 id */
  engineRequired: string[]
}

// info 过滤菜单格式
// info targets 为当前可用目标，withEngines 为安装可选引擎后可用目标
// info 两者都缺省时回退全量可写格式，避免源文件信息不足时误判
export function pickMenuFormats(
  formats: FileeFormatEntry[],
  targets: string[] | undefined,
  withEngines: string[] | undefined,
): PickedMenuFormats {
  const writable = formats.filter((item) => item.writable)
  if (targets === undefined && withEngines === undefined) {
    return { items: writable, fallbackAll: writable.length > 0, engineRequired: [] }
  }
  const available = new Set(targets ?? [])
  const reachable = new Set(withEngines ?? [])
  const items = writable.filter((item) => available.has(item.id) || reachable.has(item.id))
  if (items.length === 0) {
    return { items: writable, fallbackAll: writable.length > 0, engineRequired: [] }
  }
  const engineRequired = items
    .filter((item) => !available.has(item.id) && reachable.has(item.id))
    .map((item) => item.id)
  return { items, fallbackAll: false, engineRequired }
}

// info 按分类分组并稳定排序
export function groupFormats(
  items: FileeFormatEntry[],
): Array<{ category: string; items: FileeFormatEntry[] }> {
  const groups = new Map<string, FileeFormatEntry[]>()
  for (const item of items) {
    const list = groups.get(item.category) ?? []
    list.push(item)
    groups.set(item.category, list)
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([category, groupItems]) => ({ category, items: groupItems }))
}
