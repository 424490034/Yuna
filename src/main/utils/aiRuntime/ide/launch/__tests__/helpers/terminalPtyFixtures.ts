// info PTY 测试替身：记录启动参数并支持手动发送输出与退出事件

import type {
  TerminalPtyBackend,
  TerminalPtyDisposable,
  TerminalPtyExitInfo,
  TerminalPtyProcess,
  TerminalPtySpawnOptions,
} from '../../terminalPtyCore'

// 创建可释放句柄
function createDisposable(dispose: () => void): TerminalPtyDisposable {
  return { dispose }
}

// 伪 PTY 进程
export class FakePtyProcess implements TerminalPtyProcess {
  /** 进程号 */
  readonly pid: number
  /** 已写入数据 */
  readonly written: string[] = []
  /** 已调整尺寸 */
  readonly resized: Array<{ cols: number; rows: number }> = []
  /** 是否已请求终止 */
  killed = false
  /** 终止时是否自动触发退出 */
  autoExitOnKill = true
  /** 数据监听集合 */
  private readonly dataListeners = new Set<(data: string) => void>()
  /** 退出监听集合 */
  private readonly exitListeners = new Set<(info: TerminalPtyExitInfo) => void>()

  constructor(pid: number) {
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

  /** 终止进程并按需自动退出 */
  kill(): void {
    if (this.killed) {
      return
    }
    this.killed = true
    if (this.autoExitOnKill) {
      this.emitExit({ exitCode: 0, signal: 15 })
    }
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

// 伪 PTY 后端
export class FakePtyBackend implements TerminalPtyBackend {
  /** 已启动会话参数 */
  readonly spawned: TerminalPtySpawnOptions[] = []
  /** 已创建进程 */
  readonly processes: FakePtyProcess[] = []

  /** 启动伪进程 */
  spawn(options: TerminalPtySpawnOptions): FakePtyProcess {
    this.spawned.push(options)
    const process = new FakePtyProcess(4000 + this.processes.length)
    this.processes.push(process)
    return process
  }

  /** 按序号获取进程（默认最后一个） */
  requireProcess(index = -1): FakePtyProcess {
    const target = index < 0 ? this.processes[this.processes.length - 1] : this.processes[index]
    if (!target) {
      throw new Error(`未找到第 ${index} 个伪 PTY 进程`)
    }
    return target
  }
}
