// info 下载中心批次上下文测试

import {
  createDownloadGroup,
  getDownloadGroup,
  withDownloadGroup,
} from '../downloadGroup'

describe('downloadGroup', () => {
  it('在异步调用链内传播批次', async () => {
    const group = createDownloadGroup({
      kind: 'filee.engine',
      source: 'ide.filee.engine',
      title: '转换引擎安装',
    })
    let observed = ''
    await withDownloadGroup(group, async () => {
      await Promise.resolve()
      observed = getDownloadGroup()?.id ?? ''
    })
    expect(observed).toBe(group.id)
  })

  it('创建唯一批次 id', () => {
    const first = createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.ocr',
    })
    const second = createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.ocr',
    })
    expect(first.id).not.toBe(second.id)
  })

  it('嵌套下载调用继承同一批次', async () => {
    const group = createDownloadGroup({
      kind: 'gptsovits.engine',
      source: 'ide.gptsovits.engine',
      title: 'GPT-SoVITS 引擎安装',
    })
    const seen: string[] = []
    const nestedDownload = async (): Promise<void> => {
      await Promise.resolve()
      const current = getDownloadGroup()
      if (current) seen.push(current.id)
    }
    await withDownloadGroup(group, async () => {
      await nestedDownload()
      await nestedDownload()
    })
    expect(seen).toEqual([group.id, group.id])
  })
})
