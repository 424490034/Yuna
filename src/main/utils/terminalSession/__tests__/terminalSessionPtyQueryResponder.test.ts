// info 终端会话 PTY 查询应答集成测试：桥接输出路径回写应答且保持原始输出

import fs from 'node:fs'
import path from 'node:path'

import {
  createTerminalPtyService,
  type TerminalPtyService,
} from '../../aiRuntime/ide/launch/terminalPtyServiceCore'
import {
  createNodeProviderSpec,
  createTempDir,
  writeScript,
} from '../../aiRuntime/ide/launch/__tests__/helpers/terminalLaunchFixtures'
import { FakePtyBackend } from '../../aiRuntime/ide/launch/__tests__/helpers/terminalPtyFixtures'
import {
  createTerminalSessionPtyBridge,
  type TerminalSessionPtyBridge,
} from '../terminalSessionPtyBridgeCore'

jest.setTimeout(10_000)

// 临时目录
let tempDir = ''
// 工作目录
let workDir = ''
// 启动脚本
let script = ''
// 待清理服务
const services: TerminalPtyService[] = []

// 创建桥接实例
function createBridge(backend: FakePtyBackend): TerminalSessionPtyBridge {
  // 底层 PTY 服务
  const service = createTerminalPtyService({
    cwd: workDir,
    specs: [createNodeProviderSpec({ id: 'bash', script })],
    backend,
  })
  services.push(service)
  return createTerminalSessionPtyBridge(service)
}

beforeEach(() => {
  tempDir = createTempDir('terminal-session-pty-responder-')
  workDir = path.join(tempDir, 'work')
  fs.mkdirSync(workDir)
  script = writeScript(tempDir, 'responder.cjs', 'setInterval(() => {}, 1000)')
})

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.cleanup()))
  fs.rmSync(tempDir, { recursive: true, force: true })
})

it('输出查询时回写应答，原始输出与渲染事件保持不变', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)
  // 输出事件集合
  const outputEvents: Array<{ sessionId: string; data: string }> = []
  bridge.onOutput((event) => outputEvents.push(event))

  bridge.create({ sessionId: 'query-1' })
  // 伪 PTY 进程
  const process = backend.requireProcess(0)

  process.emitData('prompt> \x1b[6n')
  expect(process.written).toEqual(['\x1b[1;1R'])
  expect(outputEvents).toEqual([{ sessionId: 'query-1', data: 'prompt> \x1b[6n' }])

  process.emitData('\x1b]11;?\x07\x1b[c')
  expect(process.written).toEqual([
    '\x1b[1;1R',
    '\x1b]11;rgb:0000/0000/0000\x07\x1b[?1;2c',
  ])
  expect(outputEvents).toEqual([
    { sessionId: 'query-1', data: 'prompt> \x1b[6n' },
    { sessionId: 'query-1', data: '\x1b]11;?\x07\x1b[c' },
  ])
  expect(bridge.output('query-1')?.output).toBe('prompt> \x1b[6n\x1b]11;?\x07\x1b[c')
})

it('跨输出块拼接查询，分片期间不提前回写', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)

  bridge.create({ sessionId: 'split-1' })
  // 伪 PTY 进程
  const process = backend.requireProcess(0)

  process.emitData('head \x1b[')
  expect(process.written).toEqual([])

  process.emitData('6n tail')
  expect(process.written).toEqual(['\x1b[1;1R'])
  expect(bridge.output('split-1')?.output).toBe('head \x1b[6n tail')
})

it('普通输出不回写，回写的应答字节不会触发二次应答', () => {
  // 伪后端
  const backend = new FakePtyBackend()
  // 桥接实例
  const bridge = createBridge(backend)

  bridge.create({ sessionId: 'loop-1' })
  // 伪 PTY 进程
  const process = backend.requireProcess(0)

  process.emitData('just plain text\r\n')
  expect(process.written).toEqual([])

  process.emitData('\x1b[?1;2c\x1b[>0;10;1c\x1b[0n\x1b[1;1R')
  expect(process.written).toEqual([])
})
