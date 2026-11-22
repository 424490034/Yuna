// info 测试用进程内 HTTP 服务器：记录请求并支持完整关闭

import http from 'node:http'
import type { AddressInfo } from 'node:net'

/** 已记录的请求 */
export interface RecordedRequest {
  /** 请求路径 */
  url: string
  /** 请求头 */
  headers: http.IncomingHttpHeaders
}

/** 测试服务器句柄 */
export interface TestHttpServer {
  /** 服务器基地址 */
  url: string
  /** 收到的请求列表 */
  requests: RecordedRequest[]
  /** 关闭服务器 */
  close(): Promise<void>
}

/** 启动绑定随机端口的本地服务器 */
export async function startTestHttpServer(handler: http.RequestListener): Promise<TestHttpServer> {
  const requests: RecordedRequest[] = []
  const server = http.createServer((request, response) => {
    requests.push({ url: request.url ?? '', headers: request.headers })
    handler(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections()
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  }
}
