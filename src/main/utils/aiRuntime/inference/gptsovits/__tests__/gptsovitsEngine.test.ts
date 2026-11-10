/**
 * gptsovitsEngine.test — 引擎目录定位与完成标记
 * @jest-environment node
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 引擎目录替身 */
let engineDir = ''

jest.mock('../gptsovitsSettings', () => ({
  resolveGptSovitsEngineDir: () => engineDir,
  resolveGptSovitsDownloadBases: () => ['https://example.test/'],
}))

import { inspectGptSovitsEngine } from '../gptsovitsEngine'

/** 创建临时目录 */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'gptsovits-engine-'))
}

describe('gptsovitsEngine', () => {
  beforeEach(() => {
    engineDir = makeTempDir()
  })

  it('缺少 python 时视为未安装', async () => {
    const info = await inspectGptSovitsEngine(engineDir)
    expect(info.installed).toBe(false)
    expect(info.incomplete).toBe(false)
  })

  it('python 与完成标记齐备时视为已安装', async () => {
    const python = path.join(engineDir, 'runtime', process.platform === 'win32' ? 'python.exe' : 'python3')
    fs.mkdirSync(path.dirname(python), { recursive: true })
    fs.writeFileSync(python, '')
    fs.writeFileSync(path.join(engineDir, '.complete.json'), JSON.stringify({ version: 'v1' }))

    const info = await inspectGptSovitsEngine(engineDir)

    expect(info.installed).toBe(true)
    expect(info.version).toBe('v1')
    expect(info.incomplete).toBe(false)
  })

  it('只有 python 没有完成标记时标记为不完整', async () => {
    const python = path.join(engineDir, 'runtime', process.platform === 'win32' ? 'python.exe' : 'python3')
    fs.mkdirSync(path.dirname(python), { recursive: true })
    fs.writeFileSync(python, '')

    const info = await inspectGptSovitsEngine(engineDir)

    expect(info.installed).toBe(false)
    expect(info.incomplete).toBe(true)
  })
})
