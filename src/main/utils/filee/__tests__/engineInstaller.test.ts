// info Filee 引擎安装编排测试
// info 覆盖下载中心来源、校验、解包调用与已安装跳过

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

jest.mock('../paths', () => ({
  getFileeEngineDir: jest.fn(),
}))

jest.mock('../engineCatalog', () => ({
  resolveEngineCatalog: jest.fn(),
  resolveEnginePackage: jest.fn(),
}))

jest.mock('../engineUnpack', () => ({
  unpackComponent: jest.fn(),
  copyVcRuntime: jest.fn(),
}))

jest.mock('../../aiRuntime/inference/resilientDownload', () => ({
  downloadToFile: jest.fn(),
}))

import { resolveEngineCatalog, resolveEnginePackage } from '../engineCatalog'
import { unpackComponent } from '../engineUnpack'
import { getFileeEngineDir } from '../paths'
import { downloadToFile } from '../../aiRuntime/inference/resilientDownload'
import { installFileeEngine } from '../engineInstaller'

/** 测试组件 */
const COMPONENT = {
  id: 'ghostscript',
  version: '1.0.0',
  url: 'https://example.com/ghostscript-1.0.0.conda',
  sha256: '9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08',
  size: 4,
  kind: 'conda',
}

describe('installFileeEngine', () => {
  const root = path.join(os.tmpdir(), `yuna-engine-install-${process.pid}`)

  beforeEach(() => {
    jest.clearAllMocks()
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(root, { recursive: true })
    jest.mocked(getFileeEngineDir).mockReturnValue(root)
    jest.mocked(resolveEngineCatalog).mockReturnValue({
      runtimeId: 'win-x64',
      components: new Map([[COMPONENT.id, COMPONENT]]),
      packages: [],
    })
    jest.mocked(resolveEnginePackage).mockReturnValue({
      id: 'ghostscript',
      components: ['ghostscript'],
      installedSize: 4,
      converterIds: ['ghostscript'],
    })
    jest.mocked(downloadToFile).mockImplementation(async (options) => {
      fs.writeFileSync(options.dest, 'test')
      options.onProgress?.({ loaded: 4, total: 4, percent: 100 })
      return { url: options.urls[0], loaded: 4, total: 4, attempts: 1 }
    })
    jest.mocked(unpackComponent).mockImplementation(async (component, _file, targetRoot) => {
      const dir = path.join(targetRoot, component.id)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, '.filee-component'), component.sha256)
    })
  })

  it('经下载中心下载并解包', async () => {
    const progress = jest.fn()
    await installFileeEngine('ghostscript', progress, new AbortController().signal)
    expect(downloadToFile).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'ide.filee.engine', requireDownloadCenter: true }),
    )
    expect(unpackComponent).toHaveBeenCalledTimes(1)
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ stage: 'unpacking' }))
  })

  it('已安装组件跳过下载', async () => {
    const dir = path.join(root, 'ghostscript')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, '.filee-component'), COMPONENT.sha256)
    await installFileeEngine('ghostscript', jest.fn(), new AbortController().signal)
    expect(downloadToFile).not.toHaveBeenCalled()
    expect(unpackComponent).not.toHaveBeenCalled()
  })
})
