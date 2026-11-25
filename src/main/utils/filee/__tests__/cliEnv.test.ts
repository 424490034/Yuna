/**
 * filee-cli 子进程环境单测
 * 覆盖：未启用代理继承宿主环境、启用代理注入标准变量、设置读取异常回退
 */

const mockResolveOverrides = jest.fn()

jest.mock('../../aiRuntime/core/downloadProxyStore', () => ({
  resolveDownloadProxyEnvOverrides: () => mockResolveOverrides(),
}))

import { buildFileeCliEnv } from '../cliEnv'

// info Windows 的 process.env 为大小写不敏感代理，展开后按真实键名 Path 存储
const readPath = (env: NodeJS.ProcessEnv): string | undefined => env.PATH ?? env.Path

describe('buildFileeCliEnv', () => {
  beforeEach(() => {
    mockResolveOverrides.mockReset()
  })

  it('未启用代理时继承宿主环境', () => {
    mockResolveOverrides.mockReturnValue({})
    const env = buildFileeCliEnv()
    expect(readPath(env)).toBe(process.env.PATH)
    expect(env.HTTP_PROXY).toBe(process.env.HTTP_PROXY)
  })

  it('启用代理时注入标准变量并追加本机绕过', () => {
    mockResolveOverrides.mockReturnValue({
      HTTP_PROXY: 'http://127.0.0.1:7890',
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      ALL_PROXY: 'http://127.0.0.1:7890',
      http_proxy: 'http://127.0.0.1:7890',
      https_proxy: 'http://127.0.0.1:7890',
      all_proxy: 'http://127.0.0.1:7890',
      NO_PROXY: 'example.com,localhost',
      no_proxy: 'example.com,localhost',
    })
    const env = buildFileeCliEnv()
    expect(env.HTTP_PROXY).toBe('http://127.0.0.1:7890')
    expect(env.NO_PROXY).toBe('example.com,localhost,127.0.0.1,::1')
    expect(env.no_proxy).toBe(env.NO_PROXY)
  })

  it('设置读取异常时回退宿主环境', () => {
    mockResolveOverrides.mockImplementation(() => {
      throw new Error('store unavailable')
    })
    const env = buildFileeCliEnv()
    expect(readPath(env)).toBe(process.env.PATH)
  })
})
