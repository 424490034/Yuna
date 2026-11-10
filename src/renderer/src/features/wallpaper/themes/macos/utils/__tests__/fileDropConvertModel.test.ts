/**
 * 桌面拖入转换纯逻辑测试
 * 覆盖：扩展名提取、格式过滤/回退、分类分组
 */

import {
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
  const formats = [
    makeFormat('jpg', 'image'),
    makeFormat('png', 'image'),
    makeFormat('webp', 'image'),
    makeFormat('cr2', 'image', false),
  ]

  it('targets 非空时只保留交集且仅可写格式', () => {
    const result = pickMenuFormats(formats, ['jpg', 'webp', 'cr2'], undefined)
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'webp'])
    expect(result.fallbackAll).toBe(false)
    expect(result.engineRequired).toEqual([])
  })

  it('无 targets 时回退全量可写格式', () => {
    const result = pickMenuFormats(formats, undefined, undefined)
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'png', 'webp'])
    expect(result.fallbackAll).toBe(true)
  })

  it('交集为空时回退全量可写格式', () => {
    const result = pickMenuFormats(formats, ['mp4'], undefined)
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'png', 'webp'])
    expect(result.fallbackAll).toBe(true)
  })

  it('保留需要安装引擎的目标并标记置灰', () => {
    const result = pickMenuFormats(formats, ['jpg'], ['webp'])
    expect(result.items.map((item) => item.id)).toEqual(['jpg', 'webp'])
    expect(result.engineRequired).toEqual(['webp'])
    expect(result.fallbackAll).toBe(false)
  })

  it('仅需要引擎的目标也展示为置灰项', () => {
    const result = pickMenuFormats(formats, [], ['webp'])
    expect(result.items.map((item) => item.id)).toEqual(['webp'])
    expect(result.engineRequired).toEqual(['webp'])
    expect(result.fallbackAll).toBe(false)
  })
})

describe('groupFormats', () => {
  it('按分类分组并排序', () => {
    const groups = groupFormats([
      makeFormat('mp4', 'video'),
      makeFormat('jpg', 'image'),
      makeFormat('png', 'image'),
    ])
    expect(groups.map((group) => group.category)).toEqual(['image', 'video'])
    expect(groups[0].items).toHaveLength(2)
  })
})
