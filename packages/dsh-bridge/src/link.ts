import net from 'node:net'

import { JsonRpcLineTransport } from '@deepseek-ai/dsh-sdk-protocol'

import type { BridgeNotificationMap, BridgePluginRequestMap, BridgeToolCallResult } from './protocol'

// 侧信道连接接口
export interface BridgeLink {
  /** 'error'/'close' 后为 false；无重连 — 宿主持有该进程。 */
  readonly connected: boolean
  request<M extends keyof BridgePluginRequestMap>(
    method: M,
    params: BridgePluginRequestMap[M]['params'],
    signal?: AbortSignal
  ): Promise<BridgePluginRequestMap[M]['result']>
  /** 即发即弃；断连后静默丢弃（无论如何宿主已消失）。 */
  notify<M extends keyof BridgeNotificationMap>(method: M, params: BridgeNotificationMap[M]): void
  callTool(
    request: { sessionId: string; name: string; args: unknown },
    signal?: AbortSignal
  ): Promise<BridgeToolCallResult>
}

// 建立侧信道连接
export function connectBridgeLink(options: {
  socketPath: string
  onRequest: (method: string, params: Record<string, unknown>) => Promise<unknown>
}): BridgeLink {
  const socket = net.connect(options.socketPath)
  const transport = new JsonRpcLineTransport(socket, socket)
  let connected = true
  let toolCallSeq = 0

  // 标记断连并关闭传输
  const markDisconnected = () => {
    if (!connected) return
    connected = false
    // 故障关闭：所有在途请求（工具调用、审批）在此拒绝
    transport.close()
  }
  socket.on('error', markDisconnected)
  socket.on('close', markDisconnected)
  transport.onRequest(options.onRequest)
  transport.start()

  // 发起插件→宿主请求
  function request<M extends keyof BridgePluginRequestMap>(
    method: M,
    params: BridgePluginRequestMap[M]['params'],
    signal?: AbortSignal
  ): Promise<BridgePluginRequestMap[M]['result']> {
    return transport.request(method, params, signal) as Promise<BridgePluginRequestMap[M]['result']>
  }

  return {
    get connected() {
      return connected
    },
    request,
    notify(method, params) {
      if (connected) transport.notify(method, params)
    },
    callTool(toolRequest, signal) {
      if (!connected) return Promise.reject(new Error('dsh bridge host is not connected'))
      const callId = `tool-${++toolCallSeq}`
      // 中止时通知宿主取消该调用
      const onAbort = () => {
        if (connected) transport.notify('tool/cancel', { sessionId: toolRequest.sessionId, callId })
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      return request('tool/call', { ...toolRequest, callId }, signal).finally(() =>
        signal?.removeEventListener('abort', onAbort)
      )
    }
  }
}
