/**
 * officePdfService 单测
 * 覆盖：soffice 候选路径解析、转换参数构建、期望产物名、批量成功/失败映射
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}))
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../paths', () => ({
  getFileeEngineDir: jest.fn(() => ''),
  getFileeAppDir: jest.fn(() => ''),
}))
jest.mock('../engineUnpack', () => ({
  findProgramFolder: jest.fn(() => null),
}))

import { spawn } from 'node:child_process'
import {
  buildSofficeConvertArgs,
  collectSofficeCandidates,
  expectedPdfOutputPath,
  resolveSofficePath,
  runSofficePdfBatch,
  sofficeExecutableName,
} from '../officePdfService'

const mockedSpawn = spawn as unknown as jest.Mock

// info 构造假 soffice 子进程（stdout/stderr 为事件流）
function createFakeChild(): EventEmitter & {
  stdout: EventEmitter
  stderr: EventEmitter
  kill: jest.Mock
} {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter
    stderr: EventEmitter
    kill: jest.Mock
  }
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = jest.fn()
  return child
}

// info 让 mock spawn 按参数在输出目录写出 PDF（模拟 soffice 行为）
function installSofficeMock(options: { createOutput: boolean; args: string[][] }): void {
  mockedSpawn.mockImplementation((_exe: string, args: string[]) => {
    options.args.push(args)
    const outDir = args[args.indexOf('--outdir') + 1]
    const sources = args.slice(args.indexOf('--outdir') + 2)
    for (const source of sources) {
      if (options.createOutput) {
        const output = path.join(outDir, `${path.basename(source, path.extname(source))}.pdf`)
        fs.writeFileSync(output, 'pdf')
      }
    }
    const child = createFakeChild()
    setImmediate(() => child.emit('close', 0))
    return child
  })
}

let tmpRoot = ''

beforeEach(() => {
  jest.clearAllMocks()
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'office-pdf-'))
  delete process.env.YUNA_LIBREOFFICE_PATH
})

afterEach(() => {
  delete process.env.YUNA_LIBREOFFICE_PATH
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe('soffice 路径解析', () => {
  it('环境变量指向目录时优先命中其中的 soffice', () => {
    const dir = path.join(tmpRoot, 'lo')
    fs.mkdirSync(dir, { recursive: true })
    const exe = path.join(dir, sofficeExecutableName())
    fs.writeFileSync(exe, 'bin')
    process.env.YUNA_LIBREOFFICE_PATH = dir

    expect(collectSofficeCandidates()[0]).toBe(exe)
    expect(resolveSofficePath()).toBe(exe)
  })

  it('环境变量指向可执行文件时直接命中', () => {
    const exe = path.join(tmpRoot, sofficeExecutableName())
    fs.writeFileSync(exe, 'bin')
    process.env.YUNA_LIBREOFFICE_PATH = exe
    expect(resolveSofficePath()).toBe(exe)
  })

  it('无任何可用路径时返回 null', () => {
    const spy = jest.spyOn(fs, 'existsSync').mockReturnValue(false)
    try {
      expect(resolveSofficePath()).toBeNull()
    } finally {
      spy.mockRestore()
    }
  })
})

describe('buildSofficeConvertArgs', () => {
  it('包含用户目录、无头参数、pdf 转换与输出目录', () => {
    const args = buildSofficeConvertArgs({
      outDir: 'C:/out',
      sources: ['C:/in/a.docx', 'C:/in/b.xlsx'],
      profileDir: 'C:/profile',
    })
    expect(args[0]).toMatch(/^-env:UserInstallation=file:\/\/\//)
    expect(args).toEqual(
      expect.arrayContaining(['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', 'C:/out']),
    )
    expect(args.slice(-2)).toEqual(['C:/in/a.docx', 'C:/in/b.xlsx'])
  })
})

describe('expectedPdfOutputPath', () => {
  it('去扩展名后拼 .pdf', () => {
    expect(expectedPdfOutputPath('C:/out', 'C:/in/report.DOCX')).toBe(path.join('C:/out', 'report.pdf'))
  })
})

describe('runSofficePdfBatch', () => {
  it('成功时逐个回填 PDF 产物', async () => {
    const outDir = path.join(tmpRoot, 'out')
    const a = path.join(tmpRoot, 'a.docx')
    const b = path.join(tmpRoot, 'b.xlsx')
    fs.writeFileSync(a, 'x')
    fs.writeFileSync(b, 'x')
    const calls: string[][] = []
    installSofficeMock({ createOutput: true, args: calls })

    const result = await runSofficePdfBatch({ exePath: 'soffice', sources: [a, b], outDir })

    expect(mockedSpawn).toHaveBeenCalledTimes(1)
    expect(calls[0]).toContain('--convert-to')
    expect(result.items).toHaveLength(2)
    for (const item of result.items) {
      expect(item.error).toBeUndefined()
      expect(item.output && fs.existsSync(item.output)).toBe(true)
    }
  })

  it('未生成产物时按失败回填错误', async () => {
    const outDir = path.join(tmpRoot, 'out')
    const a = path.join(tmpRoot, 'a.docx')
    fs.writeFileSync(a, 'x')
    installSofficeMock({ createOutput: false, args: [] })

    const result = await runSofficePdfBatch({ exePath: 'soffice', sources: [a], outDir })

    expect(result.items[0].output).toBeUndefined()
    expect(result.items[0].error).toContain('soffice 转换失败')
  })

  it('源文件缺失时该文件直接报错且不阻塞其他文件', async () => {
    const outDir = path.join(tmpRoot, 'out')
    const missing = path.join(tmpRoot, 'missing.docx')
    const ok = path.join(tmpRoot, 'ok.docx')
    fs.writeFileSync(ok, 'x')
    installSofficeMock({ createOutput: true, args: [] })

    const result = await runSofficePdfBatch({ exePath: 'soffice', sources: [missing, ok], outDir })

    expect(result.items[0].error).toBeTruthy()
    expect(result.items[1].output && fs.existsSync(result.items[1].output as string)).toBe(true)
  })
})
