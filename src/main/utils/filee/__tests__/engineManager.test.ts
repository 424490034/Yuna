/**
 * Filee 引擎管理器测试
 * 覆盖：引擎清单解析、安装流逐行 JSON 解析、快照合并、安装启动/取消/移除
 */

import { EventEmitter } from 'node:events'

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp'), isPackaged: false },
}))
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../CliManager', () => ({
  resolveFileeCliPath: jest.fn(),
}))
jest.mock('../cliProcess', () => ({
  runCliProcess: jest.fn(),
}))
jest.mock('../cliEnv', () => ({
  buildFileeCliEnv: jest.fn(() => ({ HTTP_PROXY: 'http://test-proxy:8080' })),
}))
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}))

import { spawn } from 'node:child_process'
import { resolveFileeCliPath } from '../CliManager'
import { runCliProcess } from '../cliProcess'
import {
  cancelFileeEngineInstall,
  getFileeEnginesSnapshot,
  killAllFileeEngineProcesses,
  parseEngineListJson,
  parseEngineStreamLine,
  removeFileeEngine,
  startFileeEngineInstall,
} from '../EngineManager'

const mockedResolveCli = resolveFileeCliPath as jest.MockedFunction<typeof resolveFileeCliPath>
const mockedRunCli = runCliProcess as jest.MockedFunction<typeof runCliProcess>
const mockedSpawn = spawn as unknown as jest.Mock

// info 构造 CLI 运行结果
function cliResult(stdout: string, code = 0): { code: number; stdout: string; stderr: string } {
  return { code, stdout, stderr: code === 0 ? '' : 'failed' }
}

// info 构造假子进程（stdout/stderr 为可写事件流）
function createFakeChild(): {
  child: EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: jest.Mock }
  emitStderr: (text: string) => void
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
    emitStderr: (text) => child.stderr.emit('data', Buffer.from(text)),
    emitStdout: (text) => child.stdout.emit('data', Buffer.from(text)),
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  killAllFileeEngineProcesses()
})

describe('parseEngineListJson', () => {
  it('解析引擎清单与平台', () => {
    const parsed = parseEngineListJson(
      JSON.stringify({
        platform: 'win-x64',
        engines: [
          {
            id: 'tesseract',
            status: 'installed',
            version: '5.4.0',
            downloadable: true,
            downloadSize: 50,
            installedSize: 168,
            converters: ['tesseract'],
          },
        ],
      }),
    )
    expect(parsed?.platform).toBe('win-x64')
    expect(parsed?.engines[0]).toMatchObject({ id: 'tesseract', status: 'installed' })
  })

  it('非法输出返回 null', () => {
    expect(parseEngineListJson('oops')).toBeNull()
    expect(parseEngineListJson('{}')).toBeNull()
  })

  it('未知状态回落 notinstalled', () => {
    const parsed = parseEngineListJson(
      JSON.stringify({ engines: [{ id: 'x', status: 'weird' }] }),
    )
    expect(parsed?.engines[0].status).toBe('notinstalled')
  })
})

describe('parseEngineStreamLine', () => {
  it('解析下载进度', () => {
    const event = parseEngineStreamLine(
      '{"id":"tesseract","stage":"downloading","fraction":0.5,"bytesDone":10,"bytesTotal":20}',
    )
    expect(event).toEqual({
      type: 'progress',
      progress: { engineId: 'tesseract', stage: 'downloading', fraction: 0.5, bytesDone: 10, bytesTotal: 20 },
    })
  })

  it('解析解压阶段', () => {
    const event = parseEngineStreamLine('{"id":"tesseract","stage":"unpacking","fraction":1}')
    expect(event?.type).toBe('progress')
  })

  it('解析安装完成与移除', () => {
    expect(parseEngineStreamLine('{"id":"tesseract","state":"installed","version":"5.4.0"}')).toEqual({
      type: 'installed',
      version: '5.4.0',
    })
    expect(parseEngineStreamLine('{"id":"tesseract","state":"removed"}')).toEqual({ type: 'removed' })
  })

  it('非 JSON 行返回 null', () => {
    expect(parseEngineStreamLine('Downloading...')).toBeNull()
    expect(parseEngineStreamLine('')).toBeNull()
  })

  it('解析失败与取消终态', () => {
    expect(
      parseEngineStreamLine(
        '{"id":"pandoc","state":"failed","error":"checksum mismatch"}',
      ),
    ).toEqual({ type: 'failed', message: 'checksum mismatch' })
    expect(
      parseEngineStreamLine(
        '{"id":"pandoc","state":"cancelled","reason":"用户取消"}',
      ),
    ).toEqual({ type: 'cancelled', message: '用户取消' })
  })
})

describe('getFileeEnginesSnapshot', () => {
  it('CLI 未就绪时抛错', async () => {
    mockedResolveCli.mockReturnValue(null)
    await expect(getFileeEnginesSnapshot()).rejects.toThrow('未安装')
  })

  it('返回引擎清单并隐藏未安装的 ffmpeg（已迁至本地模型）', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    mockedRunCli.mockResolvedValue(
      cliResult(
        JSON.stringify({
          platform: 'win-x64',
          engines: [
            { id: 'pandoc', status: 'notinstalled' },
            { id: 'ffmpeg', status: 'notinstalled' },
          ],
        }),
      ),
    )
    const snapshot = await getFileeEnginesSnapshot()
    expect(snapshot.platform).toBe('win-x64')
    expect(snapshot.engines).toHaveLength(1)
    expect(snapshot.engines[0]?.id).toBe('pandoc')
    expect(snapshot.installing).toBeNull()
  })

  it('ffmpeg 由外部提供（owncopy）时保留展示', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    mockedRunCli.mockResolvedValue(
      cliResult(
        JSON.stringify({
          platform: 'win-x64',
          engines: [
            { id: 'pandoc', status: 'notinstalled' },
            { id: 'ffmpeg', status: 'owncopy', fromSystem: true },
          ],
        }),
      ),
    )
    const snapshot = await getFileeEnginesSnapshot()
    expect(snapshot.engines.map((engine) => engine.id)).toEqual(['pandoc', 'ffmpeg'])
  })

  it('解析失败时抛错', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    mockedRunCli.mockResolvedValue(cliResult('not-json'))
    await expect(getFileeEnginesSnapshot()).rejects.toThrow('解析引擎清单失败')
  })
})

describe('startFileeEngineInstall / cancel', () => {
  it('CLI 未就绪时拒绝安装', () => {
    mockedResolveCli.mockReturnValue(null)
    expect(() => startFileeEngineInstall('pandoc')).toThrow('未安装')
  })

  it('ffmpeg 安装请求被拒绝（已迁至本地模型）', () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    expect(() => startFileeEngineInstall('ffmpeg')).toThrow('本地模型')
  })

  it('安装中进度写入快照，完成后清空', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    mockedRunCli.mockResolvedValue(
      cliResult(JSON.stringify({ engines: [{ id: 'pandoc', status: 'notinstalled' }] })),
    )

    startFileeEngineInstall('pandoc')
    expect(mockedSpawn).toHaveBeenCalledWith(
      '/fake/cli',
      ['engines', 'install', 'pandoc', '--json'],
      expect.objectContaining({ env: { HTTP_PROXY: 'http://test-proxy:8080' } }),
    )
    fake.emitStderr('{"id":"pandoc","stage":"downloading","fraction":0.25,"bytesDone":1,"bytesTotal":4}\n')

    const during = await getFileeEnginesSnapshot()
    expect(during.installing).toMatchObject({ engineId: 'pandoc', fraction: 0.25 })

    fake.emitStderr('{"id":"pandoc","state":"installed","version":"3.13"}\n')
    fake.child.emit('close', 0)

    const after = await getFileeEnginesSnapshot()
    expect(after.installing).toBeNull()
  })

  it('已有安装进行中时拒绝第二个', () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    startFileeEngineInstall('pandoc')
    expect(() => startFileeEngineInstall('tesseract')).toThrow('已有引擎正在安装')
  })

  it('取消安装返回 true 并杀进程', () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    startFileeEngineInstall('pandoc')
    expect(cancelFileeEngineInstall('pandoc')).toBe(true)
    expect(fake.child.kill).toHaveBeenCalled()
    expect(cancelFileeEngineInstall('pandoc')).toBe(false)
  })

  it('非零退出记录错误', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    mockedRunCli.mockResolvedValue(
      cliResult(JSON.stringify({ engines: [{ id: 'pandoc', status: 'notinstalled' }] })),
    )
    startFileeEngineInstall('pandoc')
    fake.child.emit('close', 1)
    const snapshot = await getFileeEnginesSnapshot()
    expect(snapshot.error).toContain('退出码 1')
  })

  it('失败终态保留真实原因，不被退出码覆盖', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    mockedRunCli.mockResolvedValue(
      cliResult(JSON.stringify({ engines: [{ id: 'pandoc', status: 'notinstalled' }] })),
    )
    startFileeEngineInstall('pandoc')
    fake.emitStdout('{"id":"pandoc","state":"failed","error":"checksum mismatch"}\n')
    fake.child.emit('close', 1)
    const snapshot = await getFileeEnginesSnapshot()
    expect(snapshot.error).toBe('checksum mismatch')
  })

  it('取消终态不记为失败', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    const fake = createFakeChild()
    mockedSpawn.mockReturnValue(fake.child)
    mockedRunCli.mockResolvedValue(
      cliResult(JSON.stringify({ engines: [{ id: 'pandoc', status: 'notinstalled' }] })),
    )
    startFileeEngineInstall('pandoc')
    fake.emitStdout(
      '{"id":"pandoc","state":"cancelled","reason":"用户取消"}\n',
    )
    fake.child.emit('close', 1)
    const snapshot = await getFileeEnginesSnapshot()
    expect(snapshot.error).toBeUndefined()
  })
})

describe('removeFileeEngine', () => {
  it('移除成功', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    mockedRunCli.mockResolvedValue(cliResult(JSON.stringify({ id: 'pandoc', state: 'removed' })))
    await expect(removeFileeEngine('pandoc')).resolves.toBeUndefined()
  })

  it('移除失败抛错', async () => {
    mockedResolveCli.mockReturnValue('/fake/cli')
    mockedRunCli.mockResolvedValue(cliResult('', 1))
    await expect(removeFileeEngine('pandoc')).rejects.toThrow('引擎移除失败')
  })

  it('CLI 未就绪时抛错', async () => {
    mockedResolveCli.mockReturnValue(null)
    await expect(removeFileeEngine('pandoc')).rejects.toThrow('未安装')
  })
})
