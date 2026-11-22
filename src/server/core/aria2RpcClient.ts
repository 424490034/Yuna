import type { Aria2TaskRaw } from './taskMapper';

/** aria2 文件原始结构 */
export type Aria2FileRaw = NonNullable<Aria2TaskRaw['files']>[number];

/** aria2 URI 原始结构 */
export interface Aria2UriRaw {
  /** 下载地址 */
  uri?: string;
  /** 地址状态 */
  status?: string;
}

/** aria2 对等节点原始结构 */
export interface Aria2PeerRaw {
  /** 节点标识 */
  peerId?: string;
  /** 节点地址 */
  ip?: string;
  /** 节点端口 */
  port?: string;
  /** 节点位图 */
  bitfield?: string;
  /** 是否对当前任务限流 */
  amChoking?: string;
  /** 是否被对端限流 */
  peerChoking?: string;
  /** 下载速度 */
  downloadSpeed?: string;
  /** 上传速度 */
  uploadSpeed?: string;
  /** 是否为做种者 */
  seeder?: string;
}

/** aria2 单文件服务器集合原始结构 */
export interface Aria2ServerRaw {
  /** 文件序号 */
  index?: string;
  /** 服务器列表 */
  servers?: Array<{
    /** 声明地址 */
    uri?: string;
    /** 实际地址 */
    currentUri?: string;
    /** 下载速度 */
    downloadSpeed?: string;
  }>;
}

/** aria2 Tracker 原始结构 */
export interface Aria2TrackerRaw {
  /** Tracker 地址 */
  announce?: string;
  /** Tracker 层级 */
  tier?: string;
}

/** aria2 RPC 客户端配置 */
export interface Aria2RpcClientOptions {
  /** JSON-RPC 地址 */
  url: string;
  /** RPC 密钥 */
  secret?: string;
  /** 请求超时（毫秒） */
  timeoutMs?: number;
}

/** aria2 版本信息 */
export interface Aria2Version {
  /** 版本号 */
  version: string;
  /** 启用特性 */
  enabledFeatures?: string[];
}

/** aria2 全局统计原始结构 */
export interface Aria2GlobalStatRaw {
  /** 下载速度 */
  downloadSpeed?: string;
  /** 上传速度 */
  uploadSpeed?: string;
  /** 活动任务数 */
  numActive?: string;
  /** 等待任务数 */
  numWaiting?: string;
  /** 已停止任务数 */
  numStopped?: string;
  /** 已停止任务总数 */
  numStoppedTotal?: string;
}

/** JSON-RPC 响应结构 */
interface JsonRpcResponse<T> {
  /** 协议版本 */
  jsonrpc?: string;
  /** 请求 ID */
  id?: string | number | null;
  /** 成功结果 */
  result?: T;
  /** 错误对象 */
  error?: { code?: number; message?: string };
}

/** aria2 RPC 调用错误 */
export class Aria2RpcError extends Error {
  /** RPC 错误码 */
  readonly code: number;

  constructor(message: string, code = 0) {
    super(message);
    this.name = 'Aria2RpcError';
    this.code = code;
  }
}

/**
 * 将 RPC 错误转为可读消息
 * @param error 原始异常
 * @returns 错误消息
 */
const toRpcMessage = (error: unknown): string => {
  if (error instanceof Aria2RpcError) {
    return error.message;
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError') {
      return 'aria2 RPC 请求超时';
    }
    const cause = (error as { cause?: { code?: string; message?: string } })
      .cause;
    const causeText = cause?.code || cause?.message;
    return causeText ? `${error.message}: ${causeText}` : error.message;
  }
  return String(error);
};

/** aria2 JSON-RPC 客户端，使用全局 fetch 实现，不依赖 Electron */
export class Aria2RpcClient {
  /** JSON-RPC 地址 */
  private readonly url: string;
  /** RPC 密钥 */
  private readonly secret: string;
  /** 请求超时 */
  private readonly timeoutMs: number;
  /** 请求自增 ID */
  private nextId = 1;
  /** 进行中的请求控制器 */
  private readonly activeControllers = new Set<AbortController>();

  constructor(options: Aria2RpcClientOptions) {
    this.url = options.url;
    this.secret = options.secret || '';
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  /**
   * 在参数前追加 RPC 密钥
   * @param params 原始参数
   * @returns 完整参数
   */
  private withSecret(params: unknown[]): unknown[] {
    return this.secret ? [`token:${this.secret}`, ...params] : params;
  }

  /**
   * 调用 aria2 JSON-RPC 方法
   * @param method 方法名
   * @param params 参数列表
   * @returns 调用结果
   */
  async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const id = `${Date.now()}-${this.nextId++}`;
    const controller = new AbortController();
    this.activeControllers.add(controller);
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          params: this.withSecret(params),
        }),
        signal: controller.signal,
      });

      const text = await response.text();
      // aria2 在任务不存在或状态冲突时会返回 HTTP 400 和 JSON-RPC 错误体，
      // 必须先解析错误体，否则会丢失 not found 等状态语义
      let payload: JsonRpcResponse<T> | null = null;
      if (text.trim()) {
        try {
          payload = JSON.parse(text) as JsonRpcResponse<T>;
        } catch {
          payload = null;
        }
      }

      if (payload?.error) {
        throw new Aria2RpcError(
          payload.error.message || 'aria2 RPC 调用失败',
          payload.error.code ?? (response.ok ? 0 : response.status),
        );
      }
      if (!response.ok) {
        throw new Aria2RpcError(
          `aria2 RPC HTTP ${response.status}`,
          response.status,
        );
      }
      if (!payload) {
        throw new Aria2RpcError('aria2 RPC 返回了非法 JSON');
      }
      if (!Object.prototype.hasOwnProperty.call(payload, 'result')) {
        throw new Aria2RpcError('aria2 RPC 返回缺少 result 字段');
      }
      return payload.result as T;
    } catch (error) {
      if (error instanceof Aria2RpcError) {
        throw error;
      }
      throw new Aria2RpcError(toRpcMessage(error));
    } finally {
      clearTimeout(timer);
      this.activeControllers.delete(controller);
    }
  }

  /**
   * 终止全部进行中的 RPC 请求
   */
  close(): void {
    for (const controller of this.activeControllers) {
      controller.abort();
    }
    this.activeControllers.clear();
  }

  /**
   * 获取 aria2 版本
   * @returns 版本信息
   */
  getVersion(): Promise<Aria2Version> {
    return this.call<Aria2Version>('aria2.getVersion');
  }

  /**
   * 获取活动任务
   * @param keys 字段过滤
   * @returns 原始任务列表
   */
  tellActive(keys?: string[]): Promise<Aria2TaskRaw[]> {
    return this.call<Aria2TaskRaw[]>(
      'aria2.tellActive',
      keys ? [keys] : [],
    );
  }

  /**
   * 获取单个任务详情
   * @param gid 任务 ID
   * @param keys 字段过滤
   * @returns 原始任务
   */
  tellStatus(gid: string, keys?: string[]): Promise<Aria2TaskRaw> {
    return this.call<Aria2TaskRaw>(
      'aria2.tellStatus',
      keys ? [gid, keys] : [gid],
    );
  }

  /**
   * 修改任务选项
   * @param gid 任务 ID
   * @param options aria2 选项
   * @returns 操作结果
   */
  changeOption(
    gid: string,
    options: Record<string, string>,
  ): Promise<string> {
    return this.call<string>('aria2.changeOption', [gid, options]);
  }

  /**
   * 修改 aria2 全局选项
   * @param options 全局选项
   * @returns 操作结果
   */
  changeGlobalOption(options: Record<string, string>): Promise<string> {
    return this.call<string>('aria2.changeGlobalOption', [options]);
  }

  /**
   * 获取 aria2 全局选项
   * @returns 全局选项
   */
  getGlobalOption(): Promise<Record<string, string>> {
    return this.call<Record<string, string>>('aria2.getGlobalOption');
  }

  /**
   * 获取任务选项
   * @param gid 任务 ID
   * @returns 任务选项
   */
  getOption(gid: string): Promise<Record<string, string>> {
    return this.call<Record<string, string>>('aria2.getOption', [gid]);
  }

  /**
   * 获取任务文件列表
   * @param gid 任务 ID
   * @returns 文件列表
   */
  getFiles(gid: string): Promise<Aria2FileRaw[]> {
    return this.call<Aria2FileRaw[]>('aria2.getFiles', [gid]);
  }

  /**
   * 获取任务对等节点列表
   * @param gid 任务 ID
   * @returns 节点列表
   */
  getPeers(gid: string): Promise<Aria2PeerRaw[]> {
    return this.call<Aria2PeerRaw[]>('aria2.getPeers', [gid]);
  }

  /**
   * 获取任务下载服务器列表
   * @param gid 任务 ID
   * @returns 服务器分组列表
   */
  getServers(gid: string): Promise<Aria2ServerRaw[]> {
    return this.call<Aria2ServerRaw[]>('aria2.getServers', [gid]);
  }

  /**
   * 获取任务 URI 列表
   * @param gid 任务 ID
   * @returns URI 列表
   */
  getUris(gid: string): Promise<Aria2UriRaw[]> {
    return this.call<Aria2UriRaw[]>('aria2.getUris', [gid]);
  }

  /**
   * 调整任务在等待队列中的位置
   * @param gid 任务 ID
   * @param pos 目标位置或偏移
   * @param how 移动方式
   * @returns 调整后的位置
   */
  changePosition(
    gid: string,
    pos: number,
    how: 'POS_SET' | 'POS_CUR' | 'POS_END',
  ): Promise<number> {
    return this.call<number>('aria2.changePosition', [gid, pos, how]);
  }

  /**
   * 批量调用多个 aria2 方法
   * @param methods 方法调用列表
   * @returns 原始调用结果
   */
  multicall(methods: unknown[][]): Promise<unknown[]> {
    return this.call<unknown[]>('system.multicall', [methods]);
  }

  /**
   * 添加种子任务
   * @param torrent 种子 base64
   * @param uris 补充下载地址
   * @param options aria2 选项
   * @returns 任务 GID
   */
  addTorrent(
    torrent: string,
    uris: string[],
    options: Record<string, string | string[]>,
  ): Promise<string> {
    return this.call<string>('aria2.addTorrent', [torrent, uris, options]);
  }

  /**
   * 添加 Metalink 任务
   * @param metalink Metalink base64
   * @param options aria2 选项
   * @returns GID 列表
   */
  addMetalink(
    metalink: string,
    options: Record<string, string | string[]>,
  ): Promise<string[]> {
    return this.call<string[]>('aria2.addMetalink', [metalink, options]);
  }

  /**
   * 获取等待任务
   * @param offset 偏移量
   * @param num 数量
   * @param keys 字段过滤
   * @returns 原始任务列表
   */
  tellWaiting(
    offset: number,
    num: number,
    keys?: string[],
  ): Promise<Aria2TaskRaw[]> {
    return this.call<Aria2TaskRaw[]>(
      'aria2.tellWaiting',
      keys ? [offset, num, keys] : [offset, num],
    );
  }

  /**
   * 获取已停止任务
   * @param offset 偏移量
   * @param num 数量
   * @param keys 字段过滤
   * @returns 原始任务列表
   */
  tellStopped(
    offset: number,
    num: number,
    keys?: string[],
  ): Promise<Aria2TaskRaw[]> {
    return this.call<Aria2TaskRaw[]>(
      'aria2.tellStopped',
      keys ? [offset, num, keys] : [offset, num],
    );
  }

  /**
   * 添加 URI 任务
   * @param uris 地址列表
   * @param options aria2 选项
   * @returns 任务 GID
   */
  addUri(
    uris: string[],
    options: Record<string, string | string[]>,
  ): Promise<string> {
    return this.call<string>('aria2.addUri', [uris, options]);
  }

  /**
   * 获取全局统计
   * @returns 原始统计
   */
  getGlobalStat(): Promise<Aria2GlobalStatRaw> {
    return this.call<Aria2GlobalStatRaw>('aria2.getGlobalStat');
  }

  /**
   * 暂停全部任务
   * @returns 操作结果
   */
  pauseAll(): Promise<string> {
    return this.call<string>('aria2.pauseAll');
  }

  /**
   * 恢复全部任务
   * @returns 操作结果
   */
  unpauseAll(): Promise<string> {
    return this.call<string>('aria2.unpauseAll');
  }

  /**
   * 清理全部已停止任务记录
   * @returns 操作结果
   */
  purgeDownloadResult(): Promise<string> {
    return this.call<string>('aria2.purgeDownloadResult');
  }

  /**
   * 强制暂停任务
   * @param gid 任务 ID
   * @returns 被暂停的 GID
   */
  forcePause(gid: string): Promise<string> {
    return this.call<string>('aria2.forcePause', [gid]);
  }

  /**
   * 恢复暂停任务
   * @param gid 任务 ID
   * @returns 被恢复的 GID
   */
  unpause(gid: string): Promise<string> {
    return this.call<string>('aria2.unpause', [gid]);
  }

  /**
   * 移除活动或等待任务
   * @param gid 任务 ID
   * @returns 被移除的 GID
   */
  remove(gid: string): Promise<string> {
    return this.call<string>('aria2.remove', [gid]);
  }

  /**
   * 强制移除任务
   * @param gid 任务 ID
   * @returns 被移除的 GID
   */
  forceRemove(gid: string): Promise<string> {
    return this.call<string>('aria2.forceRemove', [gid]);
  }

  /**
   * 删除已停止任务记录
   * @param gid 任务 ID
   * @returns 操作结果
   */
  removeDownloadResult(gid: string): Promise<string> {
    return this.call<string>('aria2.removeDownloadResult', [gid]);
  }
}
