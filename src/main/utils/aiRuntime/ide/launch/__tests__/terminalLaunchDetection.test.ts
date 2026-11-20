// info 终端启动探测测试：PATH 探测、平台限制、显式覆盖、不可用原因与工作目录校验

import fs from 'node:fs'
import path from 'node:path'

import { detectTerminalProviders, validateTerminalCwd } from '../terminalLaunchCore'
import type { TerminalProviderAvailability } from '../terminalLaunchTypes'
import { createTempDir, writeExecutable } from './helpers/terminalLaunchFixtures'

// 临时目录
let tempDir = ''

// 从探测结果中取出指定提供方
function pick(list: TerminalProviderAvailability[], id: string): TerminalProviderAvailability {
  // 命中的探测结果
  const found = list.find((item) => item.id === id)
  if (!found) {
    throw new Error(`缺少提供方探测结果：${id}`)
  }
  return found
}

beforeEach(() => {
  tempDir = createTempDir('terminal-launch-detect-')
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('从 Windows PATH 探测终端提供方并按优先级排序', () => {
  writeExecutable(tempDir, 'wt.exe')
  writeExecutable(tempDir, 'powershell.exe')
  writeExecutable(tempDir, 'cmd.exe')
  // Windows 平台探测结果
  const results = detectTerminalProviders({ platform: 'win32', env: { PATH: tempDir } })

  expect(results.map((item) => item.id)).toEqual([
    'wt',
    'powershell',
    'cmd',
    'bash',
    'zsh',
    'sh',
    'tmux',
  ])
  for (const id of ['wt', 'powershell', 'cmd']) {
    expect(pick(results, id)).toMatchObject({
      available: true,
      executable: path.join(tempDir, `${id}.exe`),
    })
  }
  expect(pick(results, 'bash')).toMatchObject({
    available: false,
    reason: 'unsupported-platform',
  })
  expect(pick(results, 'tmux')).toMatchObject({
    available: false,
    reason: 'unsupported-platform',
  })
})

it('未找到可执行文件时返回明确原因', () => {
  // 空 PATH 下的探测结果
  const results = detectTerminalProviders({ platform: 'win32', env: { PATH: tempDir } })

  expect(pick(results, 'wt')).toMatchObject({
    available: false,
    executable: null,
    reason: 'executable-not-found',
  })
  expect(pick(results, 'powershell')).toMatchObject({ reason: 'executable-not-found' })
})

it('从 POSIX PATH 探测 shell 与 tmux', () => {
  for (const name of ['bash', 'zsh', 'sh', 'tmux']) {
    writeExecutable(tempDir, name)
  }
  // POSIX 平台探测结果
  const results = detectTerminalProviders({ platform: 'posix', env: { PATH: tempDir } })

  for (const id of ['bash', 'zsh', 'sh', 'tmux']) {
    expect(pick(results, id)).toMatchObject({
      available: true,
      executable: path.join(tempDir, id),
    })
  }
  expect(pick(results, 'powershell')).toMatchObject({
    available: false,
    reason: 'unsupported-platform',
  })
})

it('支持显式搜索目录替代 PATH', () => {
  writeExecutable(tempDir, 'wt.exe')
  // 显式目录探测结果
  const results = detectTerminalProviders({
    platform: 'win32',
    env: {},
    searchDirs: [tempDir],
  })

  expect(pick(results, 'wt')).toMatchObject({
    available: true,
    executable: path.join(tempDir, 'wt.exe'),
  })
})

it('显式可执行覆盖优先于 PATH', () => {
  writeExecutable(tempDir, 'powershell.exe')
  // 自定义覆盖文件
  const custom = writeExecutable(tempDir, 'custom-powershell.exe')
  // 覆盖后的探测结果
  const results = detectTerminalProviders({
    platform: 'win32',
    env: { PATH: tempDir },
    executableOverrides: { powershell: custom },
  })

  expect(pick(results, 'powershell')).toMatchObject({
    available: true,
    executable: custom,
  })
})

it('非法可执行覆盖返回 invalid-override', () => {
  // 相对路径覆盖结果
  const results = detectTerminalProviders({
    platform: 'win32',
    env: { PATH: tempDir },
    executableOverrides: { powershell: path.join('relative', 'powershell.exe') },
  })

  expect(pick(results, 'powershell')).toMatchObject({
    available: false,
    executable: null,
    reason: 'invalid-override',
  })
})

it('校验工作目录必须是存在的绝对目录', () => {
  // 有效工作目录
  const workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  // 普通文件路径
  const file = path.join(tempDir, 'file.txt')
  fs.writeFileSync(file, 'x', 'utf8')

  expect(validateTerminalCwd(workDir)).toMatchObject({
    valid: true,
    cwd: path.normalize(workDir),
  })
  expect(validateTerminalCwd(path.join(tempDir, 'missing'))).toMatchObject({
    valid: false,
    reason: 'cwd-missing',
  })
  expect(validateTerminalCwd(file)).toMatchObject({
    valid: false,
    reason: 'cwd-not-directory',
  })
  expect(validateTerminalCwd('relative/work')).toMatchObject({
    valid: false,
    reason: 'cwd-invalid',
  })
})
