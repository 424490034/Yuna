// info 子进程安全核心测试：环境过滤、目录逃逸、消息字节、请求 id、Shell 注入与结构化错误码

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { SubprocessSecurityError } from '../subprocessSecurityCore'
import { SubprocessSecurityGuard } from '../subprocessSecurityGuardCore'

/** 临时根目录 */
let tempDir = ''
/** 允许根目录 */
let rootDir = ''
/** 根目录之外的目录 */
let outsideDir = ''

/** 捕获安全校验错误 */
function captureError(run: () => unknown): SubprocessSecurityError {
  try {
    run()
  } catch (error) {
    return error as SubprocessSecurityError
  }
  throw new Error('expected security error')
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'subprocess-security-'))
  rootDir = path.join(tempDir, 'root')
  outsideDir = path.join(tempDir, 'outside')
  fs.mkdirSync(rootDir)
  fs.mkdirSync(outsideDir)
})

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('按允许列表与拒绝列表过滤环境变量', () => {
  const guard = new SubprocessSecurityGuard({
    envAllowlist: ['KEEP', 'DROP'],
    envDenylist: ['DROP'],
  })

  expect(
    guard.filterEnvironment({
      KEEP: 'yes',
      DROP: 'no',
      NODE_OPTIONS: '--inspect',
      OTHER: 'ignored',
    }),
  ).toEqual({ KEEP: 'yes' })
})

it('拒绝不存在或越出允许根目录的工作目录', () => {
  const guard = new SubprocessSecurityGuard({ allowedCwdRoots: [rootDir] })
  const missing = captureError(() =>
    guard.assertWorkingDirectory(path.join(rootDir, 'missing')),
  )
  expect(missing.code).toBe('cwd-missing')

  const outside = captureError(() => guard.assertWorkingDirectory(outsideDir))
  expect(outside.code).toBe('cwd-outside-roots')

  expect(() => guard.assertWorkingDirectory(rootDir)).not.toThrow()
})

it('拒绝超过字节上限的请求消息', () => {
  const guard = new SubprocessSecurityGuard({ maxMessageBytes: 64 })
  const oversized = captureError(() =>
    guard.encodeOutgoing({ id: 'req-1', method: 'echo', params: { value: 'x'.repeat(200) } }),
  )
  expect(oversized.code).toBe('message-too-large')
  expect(() =>
    guard.encodeOutgoing({ id: 'req-1', method: 'echo', params: { value: 'ok' } }),
  ).not.toThrow()
})

it('拒绝非法请求 id', () => {
  const guard = new SubprocessSecurityGuard({})
  const invalid = captureError(() => guard.assertRequestId('bad id!'))
  expect(invalid.code).toBe('invalid-request-id')
  expect(() => guard.assertRequestId('req-1:alpha')).not.toThrow()
})

it('拒绝命令与参数中的 Shell 元字符', () => {
  const guard = new SubprocessSecurityGuard({})
  const injected = captureError(() =>
    guard.assertSpawnInput({
      command: process.execPath,
      args: ['safe', 'value; rm -rf /'],
      cwd: rootDir,
    }),
  )
  expect(injected.code).toBe('shell-injection')
})

it('要求认证但缺少令牌时抛出结构化配置错误', () => {
  const error = captureError(() => new SubprocessSecurityGuard({ requireAuth: true }))
  expect(error).toBeInstanceOf(SubprocessSecurityError)
  expect(error.code).toBe('invalid-options')
})

it('未启用安全选项时保持原有放行行为', () => {
  const guard = new SubprocessSecurityGuard()
  const env = { KEEP: 'yes', NODE_OPTIONS: '--inspect' }

  expect(guard.enabled).toBe(false)
  expect(guard.filterEnvironment(env)).toEqual(env)
  expect(() =>
    guard.assertSpawnInput({
      command: process.execPath,
      args: ['value; rm -rf /'],
      cwd: path.join(tempDir, 'missing'),
    }),
  ).not.toThrow()
  expect(() =>
    guard.encodeOutgoing({ id: 'bad id!', method: 'echo', params: { value: 'x'.repeat(4096) } }),
  ).not.toThrow()
})
