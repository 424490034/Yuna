// info 终端会话 PTY 工厂：默认 node-pty 适配与桥接工厂适配

import * as pty from '@lydell/node-pty'
import * as os from 'node:os'

import {
  buildPowerShellInteractiveArgs,
  resolvePowerShellPath,
} from '../shell'
import type {
  TerminalPtyDisposable,
  TerminalPtyExitInfo,
} from '../aiRuntime/ide/launch/terminalPtyCore'
import type { TerminalSessionPtyBridge } from './terminalSessionPtyBridgeCore'
import { TerminalSessionPtyError } from './terminalSessionPtyBridgeTypes'

/** 会话 PTY 句柄 */
export interface TerminalSessionPtyHandle {
  /** 进程号 */
  readonly pid: number
  /** 注册输出监听 */
  onData(listener: (data: string) => void): TerminalPtyDisposable
  /** 注册退出监听 */
  onExit(listener: (info: TerminalPtyExitInfo) => void): TerminalPtyDisposable
  /** 写入数据 */
  write(data: string): void
  /** 调整尺寸 */
  resize(cols: number, rows: number): void
  /** 终止进程 */
  kill(): void
}

/** 会话 PTY 启动参数 */
export interface TerminalSessionPtySpawnParams {
  /** 会话 id */
  sessionId: string
  /** 工作目录 */
  cwd: string
  /** 列数 */
  cols: number
  /** 行数 */
  rows: number
  /** 终端提供方 id */
  providerId?: string
  /** 归属标识 */
  ownerId?: string | null
}

/** 会话 PTY 工厂 */
export interface TerminalSessionPtyFactory {
  /** 启动会话句柄 */
  spawn(params: TerminalSessionPtySpawnParams): TerminalSessionPtyHandle
}

/** 默认 node-pty 工厂 */
export const defaultTerminalSessionPtyFactory: TerminalSessionPtyFactory = {
  /** 按平台启动交互式 shell */
  spawn(params: TerminalSessionPtySpawnParams): TerminalSessionPtyHandle {
    // 交互式 shell 路径
    const shell = os.platform() === 'win32' ? resolvePowerShellPath() : 'bash'
    // 平台对应启动参数（Windows 强制 UTF-8，避免中文输出解码错位）
    const spawnArgs = os.platform() === 'win32' ? buildPowerShellInteractiveArgs() : []
    // 真实终端进程（仅继承主进程环境）
    const terminal = pty.spawn(shell, spawnArgs, {
      name: 'xterm-256color',
      cwd: params.cwd,
      env: { ...process.env },
      cols: params.cols,
      rows: params.rows,
    })
    return {
      pid: terminal.pid,
      onData: (listener) => terminal.onData(listener),
      onExit: (listener) =>
        terminal.onExit(({ exitCode, signal }) => listener({ exitCode, signal })),
      write: (data) => terminal.write(data),
      resize: (cols, rows) => terminal.resize(cols, rows),
      kill: () => terminal.kill(),
    }
  },
}

/** 创建基于 PTY 桥接的会话工厂 */
export function createTerminalSessionPtyBridgeFactory(
  bridge: TerminalSessionPtyBridge,
): TerminalSessionPtyFactory {
  return {
    /** 通过桥接创建会话句柄 */
    spawn(params: TerminalSessionPtySpawnParams): TerminalSessionPtyHandle {
      // 桥接创建结果
      const created = bridge.create({
        sessionId: params.sessionId,
        providerId: params.providerId,
        cwd: params.cwd,
        cols: params.cols,
        rows: params.rows,
        ownerId: params.ownerId,
      })
      if (!created.ok) {
        throw new TerminalSessionPtyError(created.code, created.message)
      }
      // 桥接会话 id
      const sessionId = created.session.sessionId
      return {
        pid: created.session.pid,
        onData: (listener) => {
          const unsubscribe = bridge.onOutput((event) => {
            if (event.sessionId === sessionId) {
              listener(event.data)
            }
          })
          return { dispose: unsubscribe }
        },
        onExit: (listener) => {
          const unsubscribe = bridge.onExit((event) => {
            if (event.sessionId === sessionId) {
              listener({ exitCode: event.exitCode, signal: event.signal })
            }
          })
          return { dispose: unsubscribe }
        },
        write: (data) => {
          bridge.write({ sessionId, data })
        },
        resize: (cols, rows) => {
          bridge.resize({ sessionId, cols, rows })
        },
        kill: () => {
          void bridge.destroy(sessionId)
        },
      }
    },
  }
}
