// info 启动请求校验测试：覆盖白名单、归一化、注入字符与超时边界

import path from 'node:path'

import {
  LaunchRequestError,
  validateLaunchRequest,
  type LaunchProviderPolicy,
} from '../launchRequestCore'

/** 终端提供方策略 */
const terminalProvider: LaunchProviderPolicy = {
  id: 'terminal',
  kind: 'terminal',
  executable: 'node',
  maxArgs: 4,
  maxTimeoutMs: 60_000,
}

/** 应用提供方策略 */
const appProvider: LaunchProviderPolicy = {
  id: 'app',
  kind: 'app',
  executable: 'notepad',
  maxArgs: 8,
  maxTimeoutMs: 30_000,
}

/** 校验选项 */
const options = {
  providers: [terminalProvider, appProvider],
  defaultCwd: process.cwd(),
}

/** 捕获校验错误 */
function capture(input: unknown): LaunchRequestError {
  try {
    validateLaunchRequest(input, options)
  } catch (error) {
    return error as LaunchRequestError
  }
  throw new Error('expected validation to fail')
}

it('归一化终端请求的默认值与环境变量', () => {
  const result = validateLaunchRequest(
    {
      providerId: 'terminal',
      command: 'node',
      args: ['-e', 'console.log(1)'],
      env: { FOO: 'bar', SKIP: undefined, COUNT: 2 },
      timeoutMs: 5000,
    },
    options,
  )

  expect(result.kind).toBe('terminal')
  expect(result.command).toBe('node')
  expect(result.args).toEqual(['-e', 'console.log(1)'])
  expect(result.cwd).toBe(path.normalize(process.cwd()))
  expect(result.env).toEqual({ FOO: 'bar', COUNT: '2' })
  expect(result.timeoutMs).toBe(5000)
})

it('归一化应用请求并采用默认参数与超时', () => {
  const result = validateLaunchRequest({ providerId: 'app', command: 'notepad' }, options)

  expect(result.kind).toBe('app')
  expect(result.args).toEqual([])
  expect(result.env).toEqual({})
  expect(result.timeoutMs).toBe(15_000)
})

it('拒绝未知提供方', () => {
  expect(capture({ providerId: 'ghost', command: 'node' }).code).toBe('unknown-provider')
})

it('拒绝白名单之外的可执行文件', () => {
  expect(capture({ providerId: 'terminal', command: 'cmd.exe' }).code).toBe('unauthorized-command')
})

it('拒绝参数中的 Shell 元字符', () => {
  expect(
    capture({ providerId: 'terminal', command: 'node', args: ['safe', 'a; rm -rf /'] }).code,
  ).toBe('shell-injection')
  expect(
    capture({ providerId: 'terminal', command: 'node', args: ['$(whoami)'] }).code,
  ).toBe('shell-injection')
})

it('拒绝工作目录中的 Shell 元字符', () => {
  const cwd = path.join(process.cwd(), 'bad&dir')
  expect(capture({ providerId: 'terminal', command: 'node', cwd }).code).toBe('shell-injection')
})

it('拒绝相对工作目录', () => {
  expect(
    capture({ providerId: 'terminal', command: 'node', cwd: 'relative/dir' }).code,
  ).toBe('invalid-cwd')
})

it('拒绝超时越界与非法超时', () => {
  expect(
    capture({ providerId: 'app', command: 'notepad', timeoutMs: 30_001 }).code,
  ).toBe('timeout-out-of-range')
  expect(
    capture({ providerId: 'app', command: 'notepad', timeoutMs: 0 }).code,
  ).toBe('timeout-out-of-range')
})

it('拒绝危险或非法环境变量', () => {
  expect(
    capture({ providerId: 'app', command: 'notepad', env: { NODE_OPTIONS: '--inspect' } }).code,
  ).toBe('invalid-env')
  expect(
    capture({ providerId: 'app', command: 'notepad', env: { BAD_KEY: { nested: true } } }).code,
  ).toBe('invalid-env')
})

it('拒绝超出上限的参数数量', () => {
  expect(
    capture({
      providerId: 'terminal',
      command: 'node',
      args: ['1', '2', '3', '4', '5'],
    }).code,
  ).toBe('invalid-args')
})

it('拒绝非对象请求', () => {
  expect(capture(null).code).toBe('invalid-request')
  expect(capture([]).code).toBe('invalid-request')
})
