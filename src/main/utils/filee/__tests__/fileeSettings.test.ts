/**
 * Filee 设置与路径解析测试
 * 覆盖：安装目录规范化、可写性校验、设置持久化、根目录切换、运行时产物清理安全护栏
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// info electron app 桩：userData 固定为临时目录，便于断言默认根目录
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => path.join(os.tmpdir(), 'yuna-filee-test-userdata')),
    isPackaged: false,
  },
}))
// info logger 隔离，避免 electron-log 依赖
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

import {
  assertInstallDirUsable,
  DEFAULT_FILEE_SETTINGS,
  getFileeSettings,
  normalizeInstallDir,
  updateFileeSettings,
} from '../fileeSettings'
import {
  getFileeAppDir,
  getFileeConfigDir,
  getFileeDownloadsDir,
  getFileeEngineDir,
  getFileeRootDir,
  getFileeVersionFile,
  removeFileeRuntime,
} from '../paths'

// info 每个用例独立的临时目录
let tmpRoot = ''

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'filee-settings-'))
  updateFileeSettings({ installDir: '' })
})

afterEach(() => {
  updateFileeSettings({ installDir: '' })
  fs.rmSync(tmpRoot, { recursive: true, force: true })
})

describe('normalizeInstallDir', () => {
  it('空值与空白返回空串（恢复默认）', () => {
    expect(normalizeInstallDir(undefined)).toBe('')
    expect(normalizeInstallDir(null)).toBe('')
    expect(normalizeInstallDir('')).toBe('')
    expect(normalizeInstallDir('   ')).toBe('')
  })

  it('相对路径被拒绝', () => {
    expect(() => normalizeInstallDir('relative/dir')).toThrow('绝对路径')
  })

  it('磁盘根目录被拒绝', () => {
    const driveRoot = path.parse(tmpRoot).root
    expect(() => normalizeInstallDir(driveRoot)).toThrow('磁盘根目录')
  })

  it('包含 .. 段被拒绝', () => {
    const withDotDot = `${tmpRoot}${path.sep}..${path.sep}evil`
    expect(() => normalizeInstallDir(withDotDot)).toThrow('..')
  })

  it('合法绝对路径被规范化返回', () => {
    const target = path.join(tmpRoot, 'tools', 'filee')
    expect(normalizeInstallDir(target)).toBe(path.normalize(target))
  })
})

describe('assertInstallDirUsable', () => {
  it('已存在的可写目录通过', () => {
    expect(() => assertInstallDirUsable(tmpRoot)).not.toThrow()
  })

  it('空串直接通过（默认目录）', () => {
    expect(() => assertInstallDirUsable('')).not.toThrow()
  })

  it('路径指向文件时拒绝', () => {
    const filePath = path.join(tmpRoot, 'a.txt')
    fs.writeFileSync(filePath, 'x')
    expect(() => assertInstallDirUsable(filePath)).toThrow()
  })

  it('目录不存在但父目录可写时通过', () => {
    const target = path.join(tmpRoot, 'not-exist-yet')
    expect(() => assertInstallDirUsable(target)).not.toThrow()
  })
})

describe('fileeSettings 持久化', () => {
  it('默认设置为空安装目录', () => {
    expect(getFileeSettings()).toEqual(DEFAULT_FILEE_SETTINGS)
  })

  it('默认优先使用 LibreOffice 转 PDF', () => {
    expect(getFileeSettings().pdfPreferLibreOffice).toBe(true)
  })

  it('可关闭并恢复 LibreOffice 优先', () => {
    updateFileeSettings({ pdfPreferLibreOffice: false })
    expect(getFileeSettings().pdfPreferLibreOffice).toBe(false)
    updateFileeSettings({ pdfPreferLibreOffice: true })
    expect(getFileeSettings().pdfPreferLibreOffice).toBe(true)
  })

  it('写入后读回同一安装目录', () => {
    const target = path.join(tmpRoot, 'custom')
    updateFileeSettings({ installDir: target })
    expect(getFileeSettings().installDir).toBe(path.normalize(target))
  })

  it('写入空串可恢复默认', () => {
    updateFileeSettings({ installDir: path.join(tmpRoot, 'custom') })
    updateFileeSettings({ installDir: '' })
    expect(getFileeSettings().installDir).toBe('')
  })

  it('内容美化默认关闭', () => {
    expect(getFileeSettings().beautifyEnabled).toBe(false)
  })

  it('格式清洗与内容美化互斥', () => {
    updateFileeSettings({ cleanEnabled: true })
    expect(getFileeSettings().cleanEnabled).toBe(true)
    expect(getFileeSettings().beautifyEnabled).toBe(false)

    updateFileeSettings({ beautifyEnabled: true })
    expect(getFileeSettings().beautifyEnabled).toBe(true)
    expect(getFileeSettings().cleanEnabled).toBe(false)

    updateFileeSettings({ cleanEnabled: true })
    expect(getFileeSettings().cleanEnabled).toBe(true)
    expect(getFileeSettings().beautifyEnabled).toBe(false)
  })
})

describe('filee 路径解析', () => {
  it('默认根目录为 {userData}/filee', () => {
    const expected = path.join(os.tmpdir(), 'yuna-filee-test-userdata', 'filee')
    expect(getFileeRootDir()).toBe(expected)
    expect(getFileeAppDir()).toBe(path.join(expected, 'app'))
    expect(getFileeDownloadsDir()).toBe(path.join(expected, 'downloads'))
    expect(getFileeVersionFile()).toBe(path.join(expected, '.version'))
  })

  it('自定义安装目录后各路径跟随切换', () => {
    const target = path.join(tmpRoot, 'runtime')
    updateFileeSettings({ installDir: target })
    expect(getFileeRootDir()).toBe(path.normalize(target))
    expect(getFileeAppDir()).toBe(path.join(path.normalize(target), 'app'))
  })

  it('引擎目录与配置目录不受自定义安装目录影响', () => {
    const before = { engine: getFileeEngineDir(), config: getFileeConfigDir() }
    updateFileeSettings({ installDir: path.join(tmpRoot, 'runtime') })
    expect(getFileeEngineDir()).toBe(before.engine)
    expect(getFileeConfigDir()).toBe(before.config)
  })

  it('引擎目录按平台落在 Filee 系统数据目录', () => {
    expect(getFileeEngineDir()).toContain('Filee')
    expect(getFileeEngineDir().endsWith('engines')).toBe(true)
  })
})

describe('removeFileeRuntime 安全护栏', () => {
  it('仅删除 app/downloads/.version，保留用户目录内其他文件', () => {
    const target = path.join(tmpRoot, 'runtime')
    updateFileeSettings({ installDir: target })
    fs.mkdirSync(path.join(target, 'app'), { recursive: true })
    fs.mkdirSync(path.join(target, 'downloads'), { recursive: true })
    fs.writeFileSync(path.join(target, '.version'), '2.3.0')
    fs.writeFileSync(path.join(target, 'user-file.txt'), 'keep me')

    removeFileeRuntime()

    expect(fs.existsSync(path.join(target, 'app'))).toBe(false)
    expect(fs.existsSync(path.join(target, 'downloads'))).toBe(false)
    expect(fs.existsSync(path.join(target, '.version'))).toBe(false)
    expect(fs.existsSync(path.join(target, 'user-file.txt'))).toBe(true)
  })

  it('根目录不存在时不抛错', () => {
    updateFileeSettings({ installDir: path.join(tmpRoot, 'missing') })
    expect(() => removeFileeRuntime()).not.toThrow()
  })
})
