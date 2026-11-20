// info 终端启动服务安全测试：安全选项透传到启动代理并作用于目录与环境

import fs from 'node:fs'
import path from 'node:path'

import { createTerminalLaunchService } from '../terminalLaunchServiceCore'
import type { TerminalLaunchSnapshot } from '../terminalLaunchServiceTypes'
import { createNodeProviderSpec, createTempDir, writeScript } from './helpers/terminalLaunchFixtures'

jest.setTimeout(20_000)

// 临时目录
let tempDir = ''
// 允许的工作目录
let workDir = ''
// 允许根目录之外的目录
let outsideDir = ''

// 要求快照存在
function requireSnapshot(value: TerminalLaunchSnapshot | null): TerminalLaunchSnapshot {
  if (!value) {
    throw new Error('缺少启动快照')
  }
  return value
}

beforeEach(() => {
  tempDir = createTempDir('terminal-launch-security-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  outsideDir = createTempDir('terminal-launch-outside-')
})

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
  fs.rmSync(outsideDir, { recursive: true, force: true })
})

it('安全选项拒绝越出允许根目录的工作目录', () => {
  // 标记脚本
  const script = writeScript(tempDir, 'mark.cjs', 'process.stdout.write("ok")')
  // 启用目录约束的终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    security: { allowedCwdRoots: [workDir] },
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  // 越界目录的启动结果
  const result = service.start({ cwd: outsideDir })

  expect(result).toMatchObject({ ok: false, code: 'security-rejected' })
  if (!result.ok) {
    expect(result.message).toContain('越出允许根目录')
  }
})

it('安全选项按允许列表过滤子进程环境变量', async () => {
  // 环境输出脚本
  const script = writeScript(
    tempDir,
    'env.cjs',
    'process.stdout.write(JSON.stringify(process.env))',
  )
  // 启用环境允许列表的终端启动服务
  const service = createTerminalLaunchService({
    cwd: workDir,
    security: { envAllowlist: ['TERMINAL_KEEP'] },
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  // 启动结果
  const started = service.start({
    launchId: 'env',
    env: { TERMINAL_KEEP: 'yes', TERMINAL_DROP: 'no' },
  })
  expect(started.ok).toBe(true)

  // 最终快照
  const snapshot = requireSnapshot(await service.wait('env'))
  // 子进程环境变量
  const env = JSON.parse(snapshot.stdout) as Record<string, string | undefined>

  expect(env.TERMINAL_KEEP).toBe('yes')
  expect(env.TERMINAL_DROP).toBeUndefined()
})
