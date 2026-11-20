// info node-pty 后端：把预编译 PTY 实例适配为会话核心使用的进程接口

import * as pty from '@lydell/node-pty'

import type {
  TerminalPtyBackend,
  TerminalPtyProcess,
  TerminalPtySpawnOptions,
} from './terminalPtyTypes'

/** 真实 node-pty 后端 */
export const nodePtyBackend: TerminalPtyBackend = {
  /** 启动真实 PTY 进程 */
  spawn(options: TerminalPtySpawnOptions): TerminalPtyProcess {
    // 真实 PTY 实例
    const terminal = pty.spawn(options.executable, [...options.args], {
      name: 'xterm-256color',
      cwd: options.cwd,
      env: options.env,
      cols: options.cols,
      rows: options.rows,
    })
    return {
      pid: terminal.pid,
      onData: (listener) => terminal.onData(listener),
      onExit: (listener) => terminal.onExit(({ exitCode, signal }) => listener({ exitCode, signal })),
      write: (data) => terminal.write(data),
      resize: (cols, rows) => terminal.resize(cols, rows),
      kill: () => terminal.kill(),
    }
  },
}
