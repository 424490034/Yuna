// info 终端启动命令构造测试：Windows/POSIX 参数、自动选择、显式覆盖与不可用原因

import fs from 'node:fs'
import path from 'node:path'

import { resolveTerminalLaunchCommand } from '../terminalLaunchCore'
import type {
  TerminalLaunchCommand,
  TerminalLaunchResolution,
  TerminalLaunchResolveOptions,
} from '../terminalLaunchTypes'
import { createTempDir, writeExecutable } from './helpers/terminalLaunchFixtures'

// 临时目录
let tempDir = ''
// 有效工作目录
let workDir = ''

// 执行命令解析
function resolve(options: TerminalLaunchResolveOptions): TerminalLaunchResolution {
  return resolveTerminalLaunchCommand(options)
}

// 执行命令解析并要求可用
function commandOf(options: TerminalLaunchResolveOptions): TerminalLaunchCommand {
  // 解析结果
  const result = resolve(options)
  if (!result.available) {
    throw new Error(result.detail)
  }
  return result.command
}

beforeEach(() => {
  tempDir = createTempDir('terminal-launch-command-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('构造 Windows 提供方命令与参数', () => {
  for (const name of ['wt.exe', 'powershell.exe', 'cmd.exe']) {
    writeExecutable(tempDir, name)
  }
  // Windows 探测基础选项
  const base = { platform: 'win32' as const, env: { PATH: tempDir }, cwd: workDir }

  expect(commandOf({ ...base, providerId: 'wt' })).toMatchObject({
    providerId: 'wt',
    executable: path.join(tempDir, 'wt.exe'),
    args: ['-d', workDir],
    cwd: path.normalize(workDir),
  })
  expect(commandOf({ ...base, providerId: 'powershell' })).toMatchObject({
    providerId: 'powershell',
    executable: path.join(tempDir, 'powershell.exe'),
    args: ['-NoLogo', '-NoProfile', '-NoExit'],
  })
  expect(commandOf({ ...base, providerId: 'cmd' })).toMatchObject({
    providerId: 'cmd',
    executable: path.join(tempDir, 'cmd.exe'),
    args: ['/Q', '/K'],
  })
})

it('构造 POSIX 提供方命令与参数', () => {
  for (const name of ['bash', 'zsh', 'sh', 'tmux']) {
    writeExecutable(tempDir, name)
  }
  // POSIX 探测基础选项
  const base = { platform: 'linux' as const, env: { PATH: tempDir }, cwd: workDir }

  for (const id of ['bash', 'zsh', 'sh']) {
    expect(commandOf({ ...base, providerId: id })).toMatchObject({
      providerId: id,
      executable: path.join(tempDir, id),
      args: ['-i'],
    })
  }
  expect(commandOf({ ...base, providerId: 'tmux' })).toMatchObject({
    providerId: 'tmux',
    executable: path.join(tempDir, 'tmux'),
    args: ['new-session', '-A', '-s', 'yuan', '-c', workDir],
  })
})

it('缺省自动选择首个可用提供方', () => {
  writeExecutable(tempDir, 'cmd.exe')
  // 自动选择的命令
  const command = commandOf({ platform: 'win32', env: { PATH: tempDir }, cwd: workDir })

  expect(command.providerId).toBe('cmd')
})

it('显式提供方覆盖优先于自动选择', () => {
  writeExecutable(tempDir, 'cmd.exe')
  writeExecutable(tempDir, 'powershell.exe')
  // 显式选择的命令
  const command = commandOf({
    platform: 'win32',
    env: { PATH: tempDir },
    cwd: workDir,
    providerId: 'powershell',
  })

  expect(command.providerId).toBe('powershell')
})

it('无可用提供方时返回明确原因', () => {
  // 空 PATH 下的解析结果
  const result = resolve({ platform: 'win32', env: { PATH: tempDir }, cwd: workDir })

  expect(result.available).toBe(false)
  if (result.available) {
    throw new Error('预期没有可用提供方')
  }
  expect(result.reason).toBe('no-provider-available')
  expect(result.providerId).toBeNull()
})

it('未知提供方返回 unknown-provider', () => {
  // 未知提供方 id 的解析结果
  const result = resolve({
    platform: 'win32',
    env: { PATH: tempDir },
    cwd: workDir,
    providerId: 'ghost',
  })

  expect(result.available).toBe(false)
  if (result.available) {
    throw new Error('预期未知提供方不可用')
  }
  expect(result.reason).toBe('unknown-provider')
  expect(result.providerId).toBe('ghost')
})

it('指定提供方不可用时返回对应原因', () => {
  writeExecutable(tempDir, 'cmd.exe')
  // 缺失提供方的解析结果
  const result = resolve({
    platform: 'win32',
    env: { PATH: tempDir },
    cwd: workDir,
    providerId: 'powershell',
  })

  expect(result.available).toBe(false)
  if (result.available) {
    throw new Error('预期提供方不可用')
  }
  expect(result.reason).toBe('executable-not-found')
  expect(result.providerId).toBe('powershell')
})

it('工作目录非法时返回目录原因', () => {
  writeExecutable(tempDir, 'cmd.exe')
  // 缺失目录的解析结果
  const result = resolve({
    platform: 'win32',
    env: { PATH: tempDir },
    cwd: path.join(tempDir, 'missing'),
  })

  expect(result.available).toBe(false)
  if (result.available) {
    throw new Error('预期工作目录不可用')
  }
  expect(result.reason).toBe('cwd-missing')
  expect(result.providerId).toBe('cmd')
})
