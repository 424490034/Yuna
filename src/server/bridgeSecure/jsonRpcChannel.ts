// 信封内 JSON-RPC 请求分发

import { MDXP_ERRORS } from '../mdxp/constants';
import type { MdxpHandlers } from '../mdxp/handlers';
import { MdxpError } from '../mdxp/types';
import type { BridgeChannel } from './channelTypes';
import { bridgeRequestFrameSchema } from './frames';

/** JSON-RPC 通道依赖 */
export interface JsonRpcChannelDeps {
  /** 信封通道 */
  channel: BridgeChannel;
  /** MDXP 方法处理器 */
  handlers: MdxpHandlers;
  /** 发送二进制帧 */
  sendBinary: (frame: Uint8Array) => void;
  /** 关闭连接 */
  close: (reason: string) => void;
}

/** JSON-RPC 错误响应 */
interface JsonRpcError {
  /** 错误码 */
  code: number;
  /** 错误信息 */
  message: string;
  /** 附加数据 */
  data?: Record<string, unknown>;
}

/** 将异常转换为 JSON-RPC 错误 */
const toJsonRpcError = (error: unknown): JsonRpcError => {
  if (error instanceof MdxpError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.data ? { data: { ...error.data } } : {}),
    };
  }
  const name =
    typeof error === 'object' && error !== null
      ? (error as { name?: unknown }).name
      : undefined;
  if (name === 'ZodError') {
    return { code: MDXP_ERRORS.invalidParams, message: '参数校验失败' };
  }
  return {
    code: MDXP_ERRORS.internal,
    message: error instanceof Error ? error.message : '内部错误',
  };
};

/** 信封内 JSON-RPC 通道，串行处理保证序号严格递增 */
export class JsonRpcChannel {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly deps: JsonRpcChannelDeps) {}

  /** 处理一帧客户端请求 */
  handleBinary(data: Uint8Array): Promise<void> {
    const next = this.tail.then(() => this.process(data));
    this.tail = next.catch(() => undefined);
    return next;
  }

  /** 解包、分发并回写响应 */
  private async process(data: Uint8Array): Promise<void> {
    let plaintext: Uint8Array;
    try {
      plaintext = await this.deps.channel.opener.open(data);
    } catch {
      this.deps.close('envelope-violation');
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(plaintext).toString('utf8'));
    } catch {
      this.deps.close('protocol-violation');
      return;
    }
    const parsed = bridgeRequestFrameSchema.safeParse(body);
    if (!parsed.success) {
      this.deps.close('protocol-violation');
      return;
    }
    const request = parsed.data;
    const handler = this.deps.handlers[request.method];
    if (!handler) {
      await this.respond(request.id, undefined, {
        code: MDXP_ERRORS.methodNotFound,
        message: `未知方法：${request.method}`,
      });
      return;
    }
    try {
      const result = await handler(request.params ?? {});
      await this.respond(request.id, result, null);
    } catch (error) {
      await this.respond(request.id, undefined, toJsonRpcError(error));
    }
  }

  /** 发送响应帧 */
  private async respond(
    id: string | number,
    result: unknown,
    error: JsonRpcError | null,
  ): Promise<void> {
    const frame =
      error === null
        ? { type: 'response', id, result }
        : { type: 'response', id, error };
    try {
      const plaintext = Buffer.from(JSON.stringify(frame), 'utf8');
      this.deps.sendBinary(await this.deps.channel.sealer.seal(plaintext));
    } catch {
      this.deps.close('envelope-seal-failed');
    }
  }
}
