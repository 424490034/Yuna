// info 终端启动服务解析测试：自动选择、请求覆盖、未知与不可用提供方、目录校验与重复 id

import fs from 'node:fs'
import path from 'node:path'

import { createTerminalLaunchService, type TerminalLaunchService } from '../terminalLaunchServiceCore'
import type {
  TerminalLaunchSnapshot,
  TerminalLaunchStartResult,
} from '../terminalLaunchServiceTypes'
import type { TerminalProviderSpec } from '../terminalLaunchTypes'
import { createNodeProviderSpec, createTempDir, writeScript } from './helpers/terminalLaunchFixtures'

jest.setTimeout(20_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''
// 已创建的服务
const services: TerminalLaunchService[] = []

// 创建并登记服务
function createService(
  options: Parameters<typeof createTerminalLaunchService>[0],
): TerminalLaunchService {
  // 新建的终端启动服务
  const service = createTerminalLaunchService(options)
  services.push(service)
  return service
}

// 要求启动成功
function requireStarted(result: TerminalLaunchStartResult): TerminalLaunchSnapshot {
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.launch
}

// 要求快照存在
function requireSnapshot(value: TerminalLaunchSnapshot | null): TerminalLaunchSnapshot {
  if (!value) {
    throw new Error('缺少启动快照')
  }
  return value
}

// 创建标记输出脚本
function createMarkerScript(): string {
  return writeScript(tempDir, 'mark.cjs', 'process.stdout.write(String(process.argv[3]))')
}

beforeEach(() => {
  tempDir = createTempDir('terminal-launch-resolve-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.cleanup()))
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('缺省自动选择首个提供方并允许请求显式覆盖', async () => {
  // 标记脚本
  const script = createMarkerScript()
  // 首个提供方规格
  const first = createNodeProviderSpec({ id: 'bash', script, args: ['first'] })
  // 第二个提供方规格
  const second = createNodeProviderSpec({ id: 'zsh', script, args: ['second'] })
  // 终端启动服务
  const service = createService({ cwd: workDir, specs: [first, second] })

  const auto = requireStarted(service.start({ launchId: 'auto' }))
  const explicit = requireStarted(service.start({ launchId: 'explicit', providerId: 'zsh' }))

  expect(auto.providerId).toBe('bash')
  expect(explicit.providerId).toBe('zsh')
  expect(requireSnapshot(await service.wait('auto')).stdout).toBe('first')
  expect(requireSnapshot(await service.wait('explicit')).stdout).toBe('second')
})

it('服务缺省提供方允许被请求覆盖', async () => {
  // 标记脚本
  const script = createMarkerScript()
  // 终端启动服务
  const service = createService({
    cwd: workDir,
    providerId: 'zsh',
    specs: [
      createNodeProviderSpec({ id: 'bash', script, args: ['first'] }),
      createNodeProviderSpec({ id: 'zsh', script, args: ['second'] }),
    ],
  })

  const defaulted = requireStarted(service.start({ launchId: 'defaulted' }))
  const overridden = requireStarted(service.start({ launchId: 'overridden', providerId: 'bash' }))

  expect(defaulted.providerId).toBe('zsh')
  expect(overridden.providerId).toBe('bash')
  await service.wait('defaulted')
  await service.wait('overridden')
})

it('未知提供方返回 unknown-provider', () => {
  // 标记脚本
  const script = createMarkerScript()
  // 终端启动服务
  const service = createService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })
  // 未知提供方的启动结果
  const result = service.start({ providerId: 'ghost' })

  expect(result).toMatchObject({ ok: false, code: 'unknown-provider' })
})

it('提供方不可用与全部不可用时返回明确原因', () => {
  // 缺失可执行文件的规格
  const missingSpec: TerminalProviderSpec = {
    id: 'bash',
    platforms: ['win32', 'posix'],
    executables: ['definitely-missing-terminal-binary'],
    buildArgs: () => [],
  }
  // 终端启动服务
  const service = createService({ cwd: workDir, specs: [missingSpec] })

  expect(service.start({ providerId: 'bash' })).toMatchObject({
    ok: false,
    code: 'provider-unavailable',
    reason: 'executable-not-found',
  })
  expect(service.start({})).toMatchObject({
    ok: false,
    code: 'provider-unavailable',
    reason: 'no-provider-available',
  })
})

it('非法工作目录返回 invalid-cwd', () => {
  // 标记脚本
  const script = createMarkerScript()
  // 终端启动服务
  const service = createService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })

  expect(service.start({ cwd: 'relative/work' })).toMatchObject({
    ok: false,
    code: 'invalid-cwd',
    reason: 'cwd-invalid',
  })
  expect(service.start({ cwd: path.join(tempDir, 'missing') })).toMatchObject({
    ok: false,
    code: 'invalid-cwd',
    reason: 'cwd-missing',
  })
})

it('非法请求与重复启动 id 返回 typed 失败', async () => {
  // 挂起脚本
  const script = writeScript(tempDir, 'dup.cjs', 'setInterval(() => {}, 1000)')
  // 终端启动服务
  const service = createService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })

  expect(service.start(null)).toMatchObject({ ok: false, code: 'invalid-request' })
  expect(service.start({ env: { 'BAD-KEY': 'x' } })).toMatchObject({
    ok: false,
    code: 'invalid-request',
  })
  requireStarted(service.start({ launchId: 'dup' }))
  expect(service.start({ launchId: 'dup' })).toMatchObject({
    ok: false,
    code: 'duplicate-launch',
  })

  await service.stop('dup')
})

it('未知启动的查询与停止返回明确结果', async () => {
  // 标记脚本
  const script = createMarkerScript()
  // 终端启动服务
  const service = createService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
  })

  expect(service.status('ghost')).toBeNull()
  expect(await service.wait('ghost')).toBeNull()
  expect(await service.stop('ghost')).toMatchObject({ ok: false, code: 'unknown-launch' })
})
