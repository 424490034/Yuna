// info 下载任务来源注册表测试
// info 覆盖登记、读取、列表附加与磁盘恢复

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { TaskSourceRegistry } from '../taskSourceRegistry'

/** 创建临时目录 */
function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-task-source-'))
}

describe('TaskSourceRegistry', () => {
  it('登记并读取任务来源', () => {
    const file = path.join(tempDir(), 'sources.json')
    const registry = new TaskSourceRegistry(file)
    registry.register('gid-1', 'ide.local-model.ocr')
    expect(registry.get('gid-1')).toBe('ide.local-model.ocr')
    expect(registry.get('missing')).toBeUndefined()
  })

  it('为任务列表附加来源', () => {
    const registry = new TaskSourceRegistry(path.join(tempDir(), 'sources.json'))
    registry.register('gid-1', 'ide.filee.engine')
    const tasks = registry.decorateList([{ gid: 'gid-1' }, { gid: 'gid-2' }])
    expect(tasks[0]).toEqual({ gid: 'gid-1', source: 'ide.filee.engine' })
    expect(tasks[1]).toEqual({ gid: 'gid-2' })
  })

  it('忘记任务后不再返回来源', () => {
    const registry = new TaskSourceRegistry(path.join(tempDir(), 'sources.json'))
    registry.register('gid-1', 'ide.gptsovits.engine')
    registry.forget('gid-1')
    expect(registry.get('gid-1')).toBeUndefined()
  })

  it('重新加载后恢复来源', () => {
    const file = path.join(tempDir(), 'sources.json')
    const first = new TaskSourceRegistry(file)
    first.register('gid-1', 'ide.local-model.ffmpeg')
    first.flushNow()
    const second = new TaskSourceRegistry(file)
    expect(second.get('gid-1')).toBe('ide.local-model.ffmpeg')
  })

  it('持久化并读取批次信息', () => {
    const file = path.join(tempDir(), 'sources.json')
    const first = new TaskSourceRegistry(file)
    first.register('gid-1', 'ide.filee.engine', {
      id: 'dlg_1',
      kind: 'filee.engine',
      source: 'ide.filee.engine',
      title: '转换引擎安装',
      createdAt: 100,
    })
    first.flushNow()

    const second = new TaskSourceRegistry(file)
    expect(second.get('gid-1')).toBe('ide.filee.engine')
    expect(second.getGroup('gid-1')).toMatchObject({
      id: 'dlg_1',
      kind: 'filee.engine',
      title: '转换引擎安装',
    })
  })

  it('旧数据没有 group 时保持兼容', () => {
    const file = path.join(tempDir(), 'sources.json')
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        entries: {
          'gid-old': {
            source: 'ide.local-model.ocr',
            createdAt: Date.now(),
          },
        },
      }),
      'utf8',
    )
    const registry = new TaskSourceRegistry(file)
    expect(registry.get('gid-old')).toBe('ide.local-model.ocr')
    expect(registry.getGroup('gid-old')).toBeUndefined()
  })

  it('decorateList 同时附加来源与批次', () => {
    const file = path.join(tempDir(), 'sources.json')
    const registry = new TaskSourceRegistry(file)
    registry.register('gid-1', 'ide.gptsovits.engine', {
      id: 'dlg_1',
      kind: 'gptsovits.engine',
      source: 'ide.gptsovits.engine',
      title: 'GPT-SoVITS 引擎安装',
      createdAt: 1,
    })
    expect(registry.decorateList([{ gid: 'gid-1' }])).toEqual([
      {
        gid: 'gid-1',
        source: 'ide.gptsovits.engine',
        group: expect.objectContaining({ id: 'dlg_1' }),
      },
    ])
  })
})
