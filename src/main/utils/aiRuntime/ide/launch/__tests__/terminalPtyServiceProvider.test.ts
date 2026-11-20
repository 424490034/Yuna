// info PTY 服务提供方与安全测试：自动选择、显式覆盖、安全目录与环境过滤

import fs from 'node:fs'
import path from 'node:path'

import {
  createTerminalPtyService,
  type TerminalPtyService,
  type TerminalPtyServiceOptions,
  type TerminalPtySessionSnapshot,
  type TerminalPtyStartResult,
} from '../terminalPtyServiceCore'
import {
  createNodeProviderSpec,
  createTempDir,
  writeScript,
} from './helpers/terminalLaunchFixtures'
import { FakePtyBackend } from './helpers/terminalPtyFixtures'

jest.setTimeout(10_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''
// 目录外目录
let outsideDir = ''
// 启动脚本
let script = ''
// 待清理服务
const services: TerminalPtyService[] = []

// 创建测试服务
function createService(
  backend: FakePtyBackend,
  options: Partial<TerminalPtyServiceOptions> = {},
): TerminalPtyService {
  // 新服务实例
  const service = createTerminalPtyService({
    cwd: workDir,
    specs: [
      createNodeProviderSpec({ id: 'bash', script }),
      createNodeProviderSpec({ id: 'zsh', script }),
    ],
    backend,
    ...options,
  })
  services.push(service)
  return service
}

// 要求启动成功
function requireStarted(result: TerminalPtyStartResult): TerminalPtySessionSnapshot {
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.session
}

beforeEach(() => {
  tempDir = createTempDir('terminal-pty-provider-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  outsideDir = createTempDir('terminal-pty-outside-')
  script = writeScript(tempDir, 'session.cjs', 'setInterval(() => {}, 1000)')
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.cleanup()))
  fs.rmSync(tempDir, { recursive: true, force: true })
  fs.rmSync(outsideDir, { recursive: true, force: true })
})

it('缺省自动选择首个可用提供方，显式参数覆盖缺省值', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 缺省提供方为 zsh 的服务
  const service = createService(backend, { providerId: 'zsh' })

  const defaulted = requireStarted(service.start({ sessionId: 'defaulted' }))
  const overridden = requireStarted(service.start({ sessionId: 'overridden', providerId: 'bash' }))

  expect(defaulted.providerId).toBe('zsh')
  expect(overridden.providerId).toBe('bash')
})

it('未指定缺省提供方时自动选择首个可用项', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 未指定缺省提供方的服务
  const service = createService(backend)

  expect(requireStarted(service.start({ sessionId: 'auto' })).providerId).toBe('bash')
})

it('未知提供方与非法请求返回类型化失败', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 测试服务
  const service = createService(backend)

  expect(service.start({ providerId: 'ghost' })).toMatchObject({
    ok: false,
    code: 'unknown-provider',
  })
  expect(service.start(null)).toMatchObject({ ok: false, code: 'invalid-request' })
  expect(service.start({ sessionId: '' })).toMatchObject({ ok: false, code: 'invalid-request' })
  expect(service.start({ sessionId: 'bad id' })).toMatchObject({ ok: false, code: 'invalid-request' })
  expect(service.start({ cols: -1 })).toMatchObject({ ok: false, code: 'invalid-request' })
  expect(service.start({ ownerId: 42 })).toMatchObject({ ok: false, code: 'invalid-request' })
})

it('安全选项拒绝越界工作目录', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 启用目录约束的服务
  const service = createService(backend, { security: { allowedCwdRoots: [workDir] } })

  expect(service.start({ cwd: outsideDir })).toMatchObject({
    ok: false,
    code: 'security-rejected',
  })
})

it('安全选项按允许列表过滤会话环境', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 启用环境允许列表的服务
  const service = createService(backend, {
    security: { envAllowlist: ['PTY_KEEP'] },
  })

  requireStarted(
    service.start({
      sessionId: 'env',
      env: { PTY_KEEP: 'yes', PTY_DROP: 'no' },
    }),
  )
  // 启动环境
  const env = backend.spawned[0]?.env ?? {}

  expect(env.PTY_KEEP).toBe('yes')
  expect(env.PTY_DROP).toBeUndefined()
})
