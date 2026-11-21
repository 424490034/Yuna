// info Tern 目标操作：在 TernWireClient 上构建真实请求帧、校验响应并映射错误
// info 不伪造目标：目标操作必须携带并回显真实目标编号，缺失或错配直接失败

import { type TernTarget } from './browserTernCore';
import { type TernWireRequestOptions } from './browserTernWireTypes';
import {
  assertTargetMatch,
  mapWireError,
  parseActionEnvelope,
  parseBlockList,
  parseStatus,
  parseTargetEnvelope,
  parseTargetList,
  requireInput,
  requirePoint,
  requireTargetToken,
} from './browserTernOperationParse';
import {
  DEFAULT_TERN_OPERATION_TIMEOUT_MS,
  type TernBlock,
  type TernClickPoint,
  type TernOperationOptions,
  type TernOperationTransport,
  type TernOperationsOptions,
  type TernStatus,
} from './browserTernOperationTypes';

export { DEFAULT_TERN_OPERATION_TIMEOUT_MS, TernOperationError } from './browserTernOperationTypes';
export type {
  TernBlock,
  TernClickPoint,
  TernOperationErrorKind,
  TernOperationOptions,
  TernOperationTransport,
  TernOperationsOptions,
  TernStatus,
} from './browserTernOperationTypes';

/** 单次操作调用描述 */
interface TernOperationCall<T> {
  /** 请求体（不含 id） */
  body: Record<string, unknown>;
  /** 关联目标编号 */
  target?: string;
  /** 操作参数 */
  options?: TernOperationOptions;
  /** 结果解析器 */
  parse(result: unknown): T;
}

/** Tern 目标操作客户端 */
export class TernOperations {
  /** 底层线路传输 */
  readonly #transport: TernOperationTransport;
  /** 默认请求超时 */
  readonly #requestTimeoutMs: number;

  constructor(options: TernOperationsOptions) {
    this.#transport = options.transport;
    this.#requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_TERN_OPERATION_TIMEOUT_MS;
  }

  /** 列出真实目标 */
  async listTargets(options?: TernOperationOptions): Promise<TernTarget[]> {
    return await this.#call({ body: { op: 'targets' }, options, parse: parseTargetList });
  }

  /** 列出真实块 */
  async listBlocks(options?: TernOperationOptions): Promise<TernBlock[]> {
    return await this.#call({ body: { op: 'blocks' }, options, parse: parseBlockList });
  }

  /** 选择目标 */
  async selectTarget(target: string, options?: TernOperationOptions): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    return await this.#call({
      body: { op: 'select', target: token },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseTargetEnvelope(result, '选择目标'), '选择目标'),
    });
  }

  /** 打开目标，可选跳转地址 */
  async openTarget(
    target: string,
    url?: string,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    /** 已校验跳转地址 */
    const nextUrl = url === undefined ? undefined : requireInput(url, '打开地址');
    return await this.#call({
      body: { op: 'open', target: token, ...(nextUrl !== undefined ? { url: nextUrl } : {}) },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseActionEnvelope(result, 'opened', '打开目标'), '打开目标'),
    });
  }

  /** 关闭目标 */
  async closeTarget(target: string, options?: TernOperationOptions): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    return await this.#call({
      body: { op: 'close', target: token },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseActionEnvelope(result, 'closed', '关闭目标'), '关闭目标'),
    });
  }

  /** 聚焦目标 */
  async focusTarget(target: string, options?: TernOperationOptions): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    return await this.#call({
      body: { op: 'focus', target: token },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseActionEnvelope(result, 'focused', '聚焦目标'), '聚焦目标'),
    });
  }

  /** 在目标内点击坐标 */
  async clickTarget(
    target: string,
    point: TernClickPoint,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    /** 已校验坐标 */
    const at = requirePoint(point);
    return await this.#call({
      body: { op: 'click', target: token, x: at.x, y: at.y },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseActionEnvelope(result, 'clicked', '点击目标'), '点击目标'),
    });
  }

  /** 在目标内输入文本 */
  async typeTarget(
    target: string,
    text: string,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    /** 已校验文本 */
    const input = requireInput(text, '输入文本');
    return await this.#call({
      body: { op: 'type', target: token, text: input },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseActionEnvelope(result, 'typed', '输入文本'), '输入文本'),
    });
  }

  /** 在目标内按键 */
  async keyTarget(
    target: string,
    key: string,
    options?: TernOperationOptions,
  ): Promise<TernTarget> {
    /** 已校验目标编号 */
    const token = requireTargetToken(target);
    /** 已校验按键 */
    const input = requireInput(key, '按键名称');
    return await this.#call({
      body: { op: 'key', target: token, key: input },
      target: token,
      options,
      parse: (result) => assertTargetMatch(token, parseActionEnvelope(result, 'pressed', '按键'), '按键'),
    });
  }

  /** 读取面板状态 */
  async status(options?: TernOperationOptions): Promise<TernStatus> {
    return await this.#call({ body: { op: 'status' }, options, parse: parseStatus });
  }

  /** 关闭底层线路 */
  close(): void {
    this.#transport.close();
  }

  /** 发送请求、应用超时并解析结果 */
  async #call<T>(call: TernOperationCall<T>): Promise<T> {
    /** 本次请求参数 */
    const requestOptions: TernWireRequestOptions = {
      timeoutMs: call.options?.timeoutMs ?? this.#requestTimeoutMs,
    };
    try {
      /** 线路原始结果 */
      const result = await this.#transport.request(call.body, requestOptions);
      return call.parse(result);
    } catch (error) {
      throw mapWireError(error, call.target);
    }
  }
}
