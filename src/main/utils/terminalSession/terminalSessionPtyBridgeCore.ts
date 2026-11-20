// info 终端会话 PTY 桥接实现：映射创建、写入、尺寸、销毁、查询、输出与退出

import type { TerminalPtyStopResult } from '../aiRuntime/ide/launch/terminalPtyServiceCore'
import type {
  TerminalSessionExitEvent,
  TerminalSessionInputParams,
  TerminalSessionOutputEvent,
  TerminalSessionResizeParams,
} from './types'
import {
  createTerminalSessionPtyFailure,
  normalizeTerminalSessionPtyOutputLimit,
  sliceTerminalSessionPtyOutput,
  toTerminalSessionPtySnapshot,
  translateTerminalSessionPtyException,
  translateTerminalSessionPtyFailure,
} from './terminalSessionPtyBridgeSupport'
import type {
  TerminalSessionPtyBridge,
  TerminalSessionPtyCreateInput,
  TerminalSessionPtyCreateResult,
  TerminalSessionPtyDestroyResult,
  TerminalSessionPtyOutput,
  TerminalSessionPtyServiceLike,
  TerminalSessionPtySnapshot,
} from './terminalSessionPtyBridgeTypes'

export type { TerminalSessionPtyBridge } from './terminalSessionPtyBridgeTypes'

/** 判断会话 id 是否为非空字符串 */
function isValidSessionId(sessionId: unknown): sessionId is string {
  return typeof sessionId === 'string' && sessionId.trim().length > 0
}

/** 终端会话 PTY 桥接实现 */
export class TerminalSessionPtyBridgeCore implements TerminalSessionPtyBridge {
  /** 底层 PTY 服务 */
  private readonly service: TerminalSessionPtyServiceLike

  constructor(service: TerminalSessionPtyServiceLike) {
    this.service = service
  }

  /** 创建会话并映射结果 */
  create(input: TerminalSessionPtyCreateInput): TerminalSessionPtyCreateResult {
    try {
      // 底层启动结果
      const result = this.service.start(input)
      if (!result.ok) {
        return translateTerminalSessionPtyFailure(result)
      }
      return { ok: true, session: toTerminalSessionPtySnapshot(result.session) }
    } catch (error) {
      return translateTerminalSessionPtyException(error, input.sessionId)
    }
  }

  /** 写入会话数据 */
  write(params: TerminalSessionInputParams): boolean {
    if (!isValidSessionId(params?.sessionId) || typeof params.data !== 'string') {
      return false
    }
    return this.service.write(params.sessionId, params.data)
  }

  /** 调整会话尺寸 */
  resize(params: TerminalSessionResizeParams): boolean {
    if (!isValidSessionId(params?.sessionId)) {
      return false
    }
    return this.service.resize(params.sessionId, params.cols, params.rows)
  }

  /** 销毁会话并映射结果 */
  async destroy(sessionId: string): Promise<TerminalSessionPtyDestroyResult> {
    if (!isValidSessionId(sessionId)) {
      return createTerminalSessionPtyFailure('invalid-request', '会话 id 必须是非空字符串', sessionId)
    }
    try {
      // 底层停止结果
      const result: TerminalPtyStopResult = await this.service.stop(sessionId)
      if (!result.ok) {
        return translateTerminalSessionPtyFailure(result)
      }
      return { ok: true, session: toTerminalSessionPtySnapshot(result.session) }
    } catch (error) {
      return translateTerminalSessionPtyException(error, sessionId)
    }
  }

  /** 查询会话快照 */
  status(sessionId: string): TerminalSessionPtySnapshot | null {
    if (!isValidSessionId(sessionId)) {
      return null
    }
    // 底层会话快照
    const snapshot = this.service.status(sessionId)
    return snapshot === null ? null : toTerminalSessionPtySnapshot(snapshot)
  }

  /** 列出活跃会话快照 */
  list(): TerminalSessionPtySnapshot[] {
    return this.service.list().map(toTerminalSessionPtySnapshot)
  }

  /** 读取会话输出片段 */
  output(sessionId: string, maxChars?: number): TerminalSessionPtyOutput | null {
    // 底层会话快照
    const snapshot = this.status(sessionId)
    if (snapshot === null) {
      return null
    }
    // 归一化输出上限
    const limit = normalizeTerminalSessionPtyOutputLimit(maxChars)
    // 截取后的输出
    const sliced = sliceTerminalSessionPtyOutput(snapshot.output, limit)
    return { sessionId: snapshot.sessionId, output: sliced.output, truncated: sliced.truncated }
  }

  /** 订阅会话输出 */
  onOutput(listener: (event: TerminalSessionOutputEvent) => void): () => void {
    return this.service.onData((event) => listener({ sessionId: event.sessionId, data: event.data }))
  }

  /** 订阅会话退出 */
  onExit(listener: (event: TerminalSessionExitEvent) => void): () => void {
    return this.service.onExit((event) =>
      listener({ sessionId: event.sessionId, exitCode: event.exitCode, signal: event.signal }),
    )
  }

  /** 释放全部底层资源 */
  async cleanup(): Promise<void> {
    await this.service.cleanup()
  }
}

/** 创建终端会话 PTY 桥接 */
export function createTerminalSessionPtyBridge(
  service: TerminalSessionPtyServiceLike,
): TerminalSessionPtyBridge {
  return new TerminalSessionPtyBridgeCore(service)
}
