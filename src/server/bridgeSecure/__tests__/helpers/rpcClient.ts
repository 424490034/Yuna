// 测试客户端通过信封发送 JSON-RPC 请求

import { parseObject } from './bridgeMessageQueue';
import type { SecureClient } from './clientTypes';

/** JSON-RPC 响应 */
export interface RpcResponse {
  /** 响应标识 */
  id: string | number;
  /** 成功结果 */
  result?: unknown;
  /** 错误信息 */
  error?: { code: number; message: string };
}

/** 通过信封发送 JSON-RPC 请求 */
export const sendRequest = async (
  client: SecureClient,
  id: number,
  method: string,
  params: unknown,
): Promise<RpcResponse> => {
  client.ws.send(
    Buffer.from(
      await client.sealer.seal(
        Buffer.from(JSON.stringify({ type: 'request', id, method, params })),
      ),
    ),
  );
  for (;;) {
    const body = parseObject(
      Buffer.from(
        await client.opener.open(await client.queue.nextBinary()),
      ).toString('utf8'),
    );
    if (body.type === 'response' && body.id === id) {
      const error = body.error;
      if (
        typeof error === 'object' &&
        error !== null &&
        typeof (error as { code?: unknown }).code === 'number' &&
        typeof (error as { message?: unknown }).message === 'string'
      ) {
        return {
          id,
          error: {
            code: (error as { code: number }).code,
            message: (error as { message: string }).message,
          },
        };
      }
      return { id, result: body.result };
    }
  }
};
