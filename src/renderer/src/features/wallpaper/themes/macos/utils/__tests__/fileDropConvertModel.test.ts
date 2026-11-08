/**
 * 桌面拖入转换纯逻辑测试
 * 覆盖：扩展名提取、格式过滤/回退、分类分组、光标弹窗定位钳制
 */

import {
  MENU_HEIGHT,
  MENU_WIDTH,
  categoryLabel,
  clampMenuPosition,
  collectSourceExtensions,
  groupFormats,
  pathExtension,
  pickMenuFormats,
} from '../fileDropConvertModel'
import type { FileeFormatEntry } from '../../../../../../../../shared/types/filee'

// info 构造格式条目
function makeFormat(id: string, category: string, writable = true): FileeFormatEntry {
  return { id, name: id.toUpperCase(), category, extensions: [id], writable }
}

describe('pathExtension', () => {
  it('兼容 Windows 与 POSIX 路径', () => {
    expect(pathExtension('D:\\docs\\a.PNG')).toBe('png')
    expect(pathExtension('/home/u/a.tar.gz')).toBe('gz')
  })

  it('无扩展名与隐藏文件返回空串', () => {
    expect(pathExtension('D:\\docs\\README')).toBe('')
    expect(pathExtension('/tmp/.gitignore')).toBe('')
  })
})

describe('collectSourceExtensions', () => {
  it('去重并忽略无扩展名条目', () => {
    expect(collectSourceExtensions(['a.png', 'b.PNG', 'folder', 'c.webp'])).toEqual(['png', 'webp'])
  })
})

describe('pickMenuFormats', () => {
  const formats = [makeFormat('jpg', 'image'), makeFormat('png', 'image'), makeFormat('webp', 'image'), makeFormat('cr2', 'image', false)]

  it('targets 非空时只保留交集且仅可写格式', () => {
    const result = pickMenuFormats(formats, ['jpg', 'webp', 'cr2'])
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'webp'])
    expect(result.fallbackAll).toBe(false)
  })

  it('无 targets 时回退全量可写格式', () => {
    const result = pickMenuFormats(formats, undefined)
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'png', 'webp'])
    expect(result.fallbackAll).toBe(true)
  })

  it('交集为空时回退全量可写格式', () => {
    const result = pickMenuFormats(formats, ['mp4'])
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'png', 'webp'])
    expect(result.fallbackAll).toBe(true)
  })
})

describe('groupFormats', () => {
  it('按分类分组并排序', () => {
    const groups = groupFormats([makeFormat('mp4', 'video'), makeFormat('jpg', 'image'), makeFormat('png', 'image')])
    expect(groups.map((group) => group.category)).toEqual(['image', 'video'])
    expect(groups[0].items).toHaveLength(2)
  })
})

describe('clampMenuPosition', () => {
  it('正常位置保持光标坐标', () => {
    const pos = clampMenuPosition({
      x: 100,
      y: 100,
      width: MENU_WIDTH,
      height: MENU_HEIGHT,
      viewportWidth: 1280,
      viewportHeight: 800,
    })
    expect(pos).toEqual({ left: 100, top: 100 })
  })

  it('右侧越界时向左翻转', () => {
    const pos = clampMenuPosition({
      x: 1200,
      y: 100,
      width: MENU_WIDTH,
      height: MENU_HEIGHT,
      viewportWidth: 1280,
      viewportHeight: 800,
    })
    expect(pos.left).toBeLessThan(1200)
    expect(pos.left).toBeGreaterThanOrEqual(12)
  })

  it('底部越界时向上翻转', () => {
    const pos = clampMenuPosition({
      x: 100,
      y: 760,
      width: MENU_WIDTH,
      height: MENU_HEIGHT,
      viewportWidth: 1280,
      viewportHeight: 800,
    })
    expect(pos.top).toBeLessThan(760)
    expect(pos.top).toBeGreaterThanOrEqual(12)
  })

  it('小视口时钳制到边距', () => {
    const pos = clampMenuPosition({
      x: 10,
      y: 10,
      width: 1000,
      height: 1000,
      viewportWidth: 800,
      viewportHeight: 600,
    })
    expect(pos.left).toBe(12)
    expect(pos.top).toBe(12)
  })
})

describe('categoryLabel', () => {
  it('首字母大写，空值回落 Other', () => {
    expect(categoryLabel('image')).toBe('Image')
    expect(categoryLabel('')).toBe('Other')
  })
})
