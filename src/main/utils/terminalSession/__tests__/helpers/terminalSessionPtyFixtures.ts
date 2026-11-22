// info 终端会话 PTY 适配测试替身：记录工厂调用并支持手动触发输出与退出

import type {
  TerminalPtyDisposable,
  TerminalPtyExitInfo,
} from '../../../aiRuntime/ide/launch/terminalPtyCore'
import type {
  TerminalSessionPtyFactory,
  TerminalSessionPtyHandle,
  TerminalSessionPtySpawnParams,
} from '../../terminalSessionPtyFactory'

// 创建可释放句柄
function createDisposable(dispose: () => void): TerminalPtyDisposable {
  return { dispose }
}

// 伪会话句柄
export class FakeTerminalSessionPtyHandle implements TerminalSessionPtyHandle {
  /** 进程号 */
  readonly pid: number
  /** 已写入数据 */
  readonly written: string[] = []
  /** 已调整尺寸 */
  readonly resized: Array<{ cols: number; rows: number }> = []
  /** 是否已请求终止 */
  killed = false
  /** 数据监听集合 */
  private readonly dataListeners = new Set<(data: string) => void>()
  /** 退出监听集合 */
  private readonly exitListeners = new Set<(info: TerminalPtyExitInfo) => void>()

  constructor(pid = 9_000) {
    this.pid = pid
  }

  /** 注册数据监听 */
  onData(listener: (data: string) => void): TerminalPtyDisposable {
    this.dataListeners.add(listener)
    return createDisposable(() => this.dataListeners.delete(listener))
  }

  /** 注册退出监听 */
  onExit(listener: (info: TerminalPtyExitInfo) => void): TerminalPtyDisposable {
    this.exitListeners.add(listener)
    return createDisposable(() => this.exitListeners.delete(listener))
  }

  /** 记录写入数据 */
  write(data: string): void {
    this.written.push(data)
  }

  /** 记录尺寸调整 */
  resize(cols: number, rows: number): void {
    this.resized.push({ cols, rows })
  }

  /** 记录终止请求 */
  kill(): void {
    this.killed = true
  }

  /** 主动发送输出 */
  emitData(data: string): void {
    for (const listener of [...this.dataListeners]) {
      listener(data)
    }
  }

  /** 主动发送退出事件 */
  emitExit(info: TerminalPtyExitInfo): void {
    for (const listener of [...this.exitListeners]) {
      listener(info)
    }
  }
}

// 伪会话工厂
export class FakeTerminalSessionPtyFactory implements TerminalSessionPtyFactory {
  /** 已启动参数 */
  readonly spawned: TerminalSessionPtySpawnParams[] = []
  /** 已创建句柄 */
  readonly handles: FakeTerminalSessionPtyHandle[] = []

  /** 创建伪句柄 */
  spawn(params: TerminalSessionPtySpawnParams): FakeTerminalSessionPtyHandle {
    this.spawned.push(params)
    const handle = new FakeTerminalSessionPtyHandle(9_000 + this.handles.length)
    this.handles.push(handle)
    return handle
  }

  /** 按序号获取句柄（默认最后一个） */
  requireHandle(index = -1): FakeTerminalSessionPtyHandle {
    const target = index < 0 ? this.handles[this.handles.length - 1] : this.handles[index]
    if (!target) {
      throw new Error(`未找到第 ${index} 个伪会话句柄`)
    }
    return target
  }
}
