// info mesh 隧道连接层：加入项目 room、握手版本、断线重连与租约释放
import { canonicalProjectDir } from '../services/daemon/scopeCore';
import {
  AGENT_MESH_KIND,
  AGENT_MESH_LABEL,
  AGENT_MESH_ROOM_KEY,
  AGENT_MESH_VERSION,
  lineReader,
  type MeshDown,
  type MeshUp,
} from './meshProtocolCore';

// info 守护进程隧道最小接口
export interface MeshTunnel {
  // info 发送原始字节
  send(data: string | Uint8Array): boolean;
  // info 开始接收/关闭通知
  start(onData: (chunk: Uint8Array) => void, onClose: (reason: string | null) => void): void;
  // info 关闭隧道
  close(): void;
}

// info room 打开请求（项目作用域）
export interface MeshOpenRequest {
  // info 单位类型
  kind: string;
  // info 项目作用域
  scope: { kind: 'project'; dir: string };
  // info 单位键
  key: string;
  // info 展示标签
  label: string;
}

// info room 打开结果
export interface MeshOpenResult {
  // info 单位引用（用 id 附加隧道）
  unit: { id: string };
  // info 连接租约
  lease?: string;
}

// info 守护进程客户端最小接口（便于测试注入）
export interface MeshDaemonClient {
  // info 握手能力表
  readonly welcome: { caps: Record<string, number> };
  // info 查找或创建 room 单位
  open(request: MeshOpenRequest): Promise<MeshOpenResult>;
  // info 附加隧道
  attach(unit: string, channel?: string, signal?: AbortSignal): Promise<MeshTunnel>;
  // info 释放租约
  release(lease: string): Promise<void>;
  // info 守护进程重连通知
  onReconnect(sink: () => void): () => void;
}

// info 连接层选项
export interface MeshLinkOptions {
  // info 项目目录（room 作用域隔离依据）
  projectDir: string;
  // info 守护进程客户端
  client: MeshDaemonClient;
  // info 下行消息处理
  onDown(message: MeshDown): void;
  // info 连接建立后回调（公告状态）
  onConnected(): void;
  // info 连接断开回调（清名单与待回执）
  onDisconnected(): void;
  // info 失败诊断
  onError(error: unknown): void;
  // info 重连延迟
  rejoinDelayMs: number;
}

// info room 隧道连接层
export class MeshLink {
  // info 选项
  private readonly options: MeshLinkOptions;
  // info 生命周期中止信号
  private readonly lifetime = new AbortController();
  // info 当前 tunnel
  private tunnel: MeshTunnel | undefined;
  // info 当前租约
  private lease: string | undefined;
  // info 进行中的连接
  private joining: Promise<boolean> | undefined;
  // info 是否已启动
  private started = false;
  // info 是否已停止（停止后不再重连）
  private stopped = false;
  // info 取消重连订阅
  private unsubscribeReconnect: (() => void) | undefined;

  constructor(options: MeshLinkOptions) {
    this.options = options;
  }

  // info 启动连接（幂等）
  async start(): Promise<boolean> {
    if (this.started) {
      return this.isConnected();
    }
    this.started = true;
    this.unsubscribeReconnect = this.options.client.onReconnect(() => {
      this.tunnel?.close();
      this.clearConnection();
      this.options.onDisconnected();
      void this.rejoin();
    });
    return this.rejoin();
  }

  // info 停止并释放租约
  stop(): void {
    this.stopped = true;
    this.lifetime.abort();
    this.unsubscribeReconnect?.();
    this.unsubscribeReconnect = undefined;
    this.tunnel?.close();
    this.clearConnection();
  }

  // info 是否已连上 room
  isConnected(): boolean {
    return this.tunnel !== undefined;
  }

  // info 发送一条上行消息
  send(message: MeshUp): boolean {
    return this.tunnel?.send(`${JSON.stringify(message)}\n`) ?? false;
  }

  // info 发起重连（进行中则复用）
  private rejoin(): Promise<boolean> {
    if (this.stopped || this.lifetime.signal.aborted || this.tunnel) {
      return Promise.resolve(this.isConnected());
    }
    if (this.joining) {
      return this.joining;
    }
    this.joining = this.connect()
      .catch((error: unknown) => {
        this.options.onError(error);
        return false;
      })
      .finally(() => {
        this.joining = undefined;
      });
    return this.joining;
  }

  // info 连接 room 并挂载隧道
  private async connect(): Promise<boolean> {
    const signal = this.lifetime.signal;
    let opened: MeshOpenResult;
    try {
      opened = await this.options.client.open({
        kind: AGENT_MESH_KIND,
        scope: { kind: 'project', dir: canonicalProjectDir(this.options.projectDir) },
        key: AGENT_MESH_ROOM_KEY,
        label: AGENT_MESH_LABEL,
      });
    } catch (error) {
      this.options.onError(error);
      return false;
    }
    this.lease = opened.lease;
    if (signal.aborted || this.capsVersion() !== AGENT_MESH_VERSION) {
      this.releaseLease();
      return false;
    }
    let tunnel: MeshTunnel;
    try {
      tunnel = await this.options.client.attach(opened.unit.id, undefined, signal);
    } catch (error) {
      this.releaseLease();
      this.options.onError(error);
      return false;
    }
    if (signal.aborted || this.stopped) {
      tunnel.close();
      this.releaseLease();
      return false;
    }
    this.tunnel = tunnel;
    tunnel.start(
      lineReader((message) => {
        if (this.tunnel === tunnel && isRecord(message)) {
          this.options.onDown(message as unknown as MeshDown);
        }
      }),
      () => {
        if (this.tunnel !== tunnel) {
          return;
        }
        this.clearConnection();
        this.options.onDisconnected();
        if (!this.stopped && !signal.aborted) {
          const timer = setTimeout(() => {
            void this.rejoin();
          }, this.options.rejoinDelayMs);
          timer.unref?.();
        }
      },
    );
    this.options.onConnected();
    return true;
  }

  // info 读取守护进程公告的模块版本
  private capsVersion(): number | undefined {
    try {
      return this.options.client.welcome.caps[AGENT_MESH_KIND];
    } catch {
      return undefined;
    }
  }

  // info 释放当前租约
  private releaseLease(): void {
    const lease = this.lease;
    this.lease = undefined;
    if (lease) {
      void this.options.client.release(lease).catch(() => undefined);
    }
  }

  // info 清理连接态
  private clearConnection(): void {
    this.tunnel = undefined;
    this.releaseLease();
  }
}

// info 是否为对象记录
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
