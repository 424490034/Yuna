import type { Aria2EngineLike } from '../../src/main/utils/downloadBridge/aria2SegmentEngine';

/** JSON-RPC 错误体 */
interface JsonRpcErrorBody {
  /** 错误码 */
  code?: number;
  /** 错误信息 */
  message?: string;
}

/** JSON-RPC 响应体 */
interface JsonRpcResponse {
  /** 调用结果 */
  result?: unknown;
  /** 错误信息 */
  error?: JsonRpcErrorBody;
}

/** RPC 连接参数 */
export interface Aria2RpcOptions {
  /** RPC 端口 */
  port: number;
  /** RPC 密钥 */
  secret: string;
}

/**
 * 将选项值格式化为 aria2 可接受的字符串
 * @param value 原始值
 * @returns 字符串值
 */
const formatOption = (value: unknown): string =>
  Array.isArray(value) ? value.join('\n') : String(value);

/**
 * 最小 aria2 JSON-RPC 客户端
 * 仅实现分片引擎所需的 Aria2EngineLike 子集
 */
export class Aria2RpcClient implements Aria2EngineLike {
  /** RPC 地址 */
  #endpoint: string;
  /** 密钥 */
  #secret: string;
  /** 请求序号 */
  #id = 0;

  /**
   * @param options 连接参数
   */
  constructor(options: Aria2RpcOptions) {
    this.#endpoint = `http://127.0.0.1:${options.port}/jsonrpc`;
    this.#secret = options.secret;
  }

  /**
   * 调用 JSON-RPC 方法
   * @param method 方法名
   * @param params 参数列表
   * @returns 调用结果
   */
  async call<T>(method: string, params: unknown[]): Promise<T> {
    this.#id += 1;
    const payload = {
      jsonrpc: '2.0',
      id: this.#id,
      method,
      params: this.#secret
        ? [`token:${this.#secret}`, ...params]
        : params,
    };
    const response = await fetch(this.#endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`aria2 RPC 请求失败（${response.status}）`);
    }
    const body = (await response.json()) as JsonRpcResponse;
    if (body.error) {
      throw new Error(
        `aria2 RPC 错误（${String(body.error.code ?? '')}）：${
          body.error.message ?? '未知错误'
        }`,
      );
    }
    return body.result as T;
  }

  /**
   * 添加 URI 任务
   * @param params 添加参数
   * @returns 任务标识列表
   */
  async addUri(params: {
    uris: string[];
    outs?: string[];
    options?: Record<string, unknown>;
  }): Promise<string[]> {
    const options: Record<string, string> = {};
    for (const [key, value] of Object.entries(params.options ?? {})) {
      options[key] = formatOption(value);
    }
    const out = params.outs?.[0];
    if (out) {
      options.out = out;
    }
    const gid = await this.call<string>('aria2.addUri', [params.uris, options]);
    return [gid];
  }

  /**
   * 查询任务详情
   * @param params 查询参数
   * @returns 原始任务快照
   */
  fetchTaskItem(params: {
    gid: string;
    keys?: string[];
  }): Promise<unknown> {
    const args = params.keys ? [params.gid, params.keys] : [params.gid];
    return this.call<unknown>('aria2.tellStatus', args);
  }

  /**
   * 暂停任务
   * @param params 任务标识
   */
  pauseTask(params: { gid: string }): Promise<unknown> {
    return this.call<unknown>('aria2.pause', [params.gid]);
  }

  /**
   * 恢复任务
   * @param params 任务标识
   */
  resumeTask(params: { gid: string }): Promise<unknown> {
    return this.call<unknown>('aria2.unpause', [params.gid]);
  }

  /**
   * 强制移除任务
   * @param params 任务标识
   */
  forceRemoveTask(params: { gid: string }): Promise<unknown> {
    return this.call<unknown>('aria2.forceRemove', [params.gid]);
  }

  /**
   * 移除任务结果记录
   * @param gid 任务标识
   */
  removeTaskResult(gid: string): Promise<unknown> {
    return this.call<unknown>('aria2.removeDownloadResult', [gid]);
  }
}
