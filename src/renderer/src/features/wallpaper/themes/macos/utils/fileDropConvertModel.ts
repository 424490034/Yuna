// info 桌面拖入转换的纯逻辑
// info 负责源扩展名提取、格式过滤/回退、分类分组与光标弹窗定位钳制

import type { FileeFormatEntry } from '../../../../../../../shared/types/filee'

// info 弹窗预估尺寸（用于首次定位钳制）
export const MENU_WIDTH = 360
export const MENU_HEIGHT = 380

// info 视口边距
const VIEWPORT_MARGIN = 12

// info 分类展示名（首字母大写）
export function categoryLabel(category: string): string {
  if (!category) return 'Other'
  return category.charAt(0).toUpperCase() + category.slice(1)
}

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

// info 过滤菜单格式
// info targets 非空时只保留交集；交集为空或无 targets 时回退全量可写格式
export function pickMenuFormats(
  formats: FileeFormatEntry[],
  targets: string[] | undefined,
): { items: FileeFormatEntry[]; fallbackAll: boolean } {
  const writable = formats.filter((item) => item.writable)
  if (!targets || targets.length === 0) {
    return { items: writable, fallbackAll: writable.length > 0 }
  }
  const allowed = new Set(targets)
  const filtered = writable.filter((item) => allowed.has(item.id))
  if (filtered.length === 0) {
    return { items: writable, fallbackAll: writable.length > 0 }
  }
  return { items: filtered, fallbackAll: false }
}

// info 按分类分组并稳定排序
export function groupFormats(items: FileeFormatEntry[]): Array<{ category: string; items: FileeFormatEntry[] }> {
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

// info 计算弹窗位置：默认落在光标右下，越界时翻转并留边距
export function clampMenuPosition(params: {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}): { left: number; top: number } {
  const { x, y, width, height, viewportWidth, viewportHeight } = params
  let left = x
  let top = y
  if (left + width + VIEWPORT_MARGIN > viewportWidth) {
    left = Math.max(VIEWPORT_MARGIN, x - width)
  }
  if (top + height + VIEWPORT_MARGIN > viewportHeight) {
    top = Math.max(VIEWPORT_MARGIN, y - height)
  }
  return { left, top }
}
