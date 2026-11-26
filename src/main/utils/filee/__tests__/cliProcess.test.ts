/**
 * filee-cli 子进程运行器单测
 * 覆盖：启动时注入代理环境并正确回收输出
 */

import { EventEmitter } from 'node:events'

jest.mock('../cliEnv', () => ({
  buildFileeCliEnv: jest.fn(() => ({ HTTP_PROXY: 'http://proxy:8080' })),
}))
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}))

import { spawn } from 'node:child_process'
import { runCliProcess } from '../cliProcess'

const mockedSpawn = spawn as unknown as jest.Mock

/** 构造假子进程（stdout/stderr 为事件流） */
function createFakeChild(): {
  child: EventEmitter & {
    stdout: EventEmitter
    stderr: EventEmitter
    kill: jest.Mock
  }
  emitStdout: (text: string) => void
} {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter
    stderr: EventEmitter
    kill: jest.Mock
  }
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = jest.fn()
  return {
    child,
    emitStdout: (text) => child.stdout.emit('data', Buffer.from(text)),
  }
}

describe('runCliProcess', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('启动时注入代理环境', async () => {
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    const pending = runCliProcess('/fake/cli', ['formats', '--json'], {
      timeoutMs: 1000,
    })

    expect(mockedSpawn).toHaveBeenCalledWith(
      '/fake/cli',
      ['formats', '--json'],
      expect.objectContaining({ env: { HTTP_PROXY: 'http://proxy:8080' } }),
    )

    fake.emitStdout('{"ok":true}')
    fake.child.emit('close', 0)
    await expect(pending).resolves.toMatchObject({
      code: 0,
      stdout: '{"ok":true}',
    })
  })
})
