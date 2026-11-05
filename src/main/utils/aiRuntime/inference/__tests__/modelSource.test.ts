/**
 * @jest-environment node
 */
// info 模型镜像源测试
// info 覆盖自定义镜像优先、区域回退顺序与去重

import { mirrorUrlCandidates, modelFileUrls, modelSourceCandidates, resolveModelFileUrl } from '../modelSource'
import { updateLocalModelsSettings } from '../localModelSettings'
import { resetIsInChinaCache } from '../regionUtils'

// info mock electron（store 依赖链需要）
jest.mock('electron', () => ({
  app: { getPath: () => process.env.TEMP ?? process.env.TMPDIR ?? '/tmp' },
  BrowserWindow: { getAllWindows: () => [] },
}))

// info mock logger 避免 electron-log 加载
jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

describe('modelSource', () => {
  beforeEach(() => {
    updateLocalModelsSettings({ hfMirror: '' })
    resetIsInChinaCache()
    process.env.FORCE_CHINA_REGION = '1'
    resetIsInChinaCache()
  })

  afterEach(() => {
    delete process.env.FORCE_CHINA_REGION
    resetIsInChinaCache()
  })

  it('未配置镜像时按区域顺序输出内置源', () => {
    const urls = modelFileUrls('org/repo', 'model.onnx')
    expect(urls).toEqual([
      resolveModelFileUrl('modelscope', 'org/repo', 'model.onnx'),
      resolveModelFileUrl('huggingface', 'org/repo', 'model.onnx'),
    ])
  })

  it('自定义镜像置顶且与内置源去重', () => {
    updateLocalModelsSettings({ hfMirror: 'https://hf-mirror.example.com' })
    const urls = modelFileUrls('org/repo', 'model.onnx')
    expect(urls[0]).toBe('https://hf-mirror.example.com/org/repo/resolve/main/model.onnx')
    expect(new Set(urls).size).toBe(urls.length)
    expect(urls).toContain(resolveModelFileUrl('modelscope', 'org/repo', 'model.onnx'))
  })

  it('自定义镜像等于官方源时去重', () => {
    updateLocalModelsSettings({ hfMirror: 'https://huggingface.co' })
    const urls = modelFileUrls('org/repo', 'model.onnx')
    expect(urls.filter((url) => url.startsWith('https://huggingface.co/'))).toHaveLength(1)
  })

  it('transformers 源候选同样自定义置顶并去重', () => {
    updateLocalModelsSettings({ hfMirror: 'https://hf-mirror.example.com' })
    const sources = modelSourceCandidates()
    expect(sources[0].remoteHost).toBe('https://hf-mirror.example.com')
    const hosts = sources.map((source) => source.remoteHost)
    expect(new Set(hosts).size).toBe(hosts.length)
    expect(hosts).toContain('https://www.modelscope.cn')
  })

  it('非中国区优先 HuggingFace', () => {
    process.env.FORCE_CHINA_REGION = '0'
    resetIsInChinaCache()
    const urls = modelFileUrls('org/repo', 'model.onnx')
    expect(urls[0]).toBe(resolveModelFileUrl('huggingface', 'org/repo', 'model.onnx'))
  })

  it('镜像候选解析：HF URL 展开为全源候选', () => {
    const url = 'https://huggingface.co/org/repo/resolve/main/model.onnx'
    const candidates = mirrorUrlCandidates(url)
    expect(candidates).toContain(url)
    expect(candidates).toContain(resolveModelFileUrl('modelscope', 'org/repo', 'model.onnx'))
  })

  it('镜像候选解析：ModelScope 前缀剥除后同 repo 展开', () => {
    const url = `${resolveModelFileUrl('modelscope', 'org/repo', 'model.onnx')}`
    const candidates = mirrorUrlCandidates(url)
    expect(candidates).toContain(url)
    expect(candidates).toContain('https://huggingface.co/org/repo/resolve/main/model.onnx')
  })

  it('镜像候选解析：未知主机原样返回', () => {
    const url = 'https://cdn.example.com/random/path/file.bin'
    expect(mirrorUrlCandidates(url)).toEqual([url])
  })
})
