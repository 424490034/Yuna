/**
 * 共享纹理主进程侧类型定义：Host 控制请求、主进程应答能力、原生通道事件与回复、
 * 以及渲染层传输与导入结果结构。
 */

/** Host 控制请求：查询能力或读取合成器适配器 */
export type SharedTextureHostRequest =
  | { op: 'capabilities' }
  | {
      /** 读取 Windows 合成器纹理适配器 */
      op: 'adapter-luid';
      /** 纹理导出截止毫秒数 */
      timeoutMs: number;
    };

/** 主进程返回的能力信息（含宿主连接纹理通道所需的 hop 与 ingress 位置） */
export interface SharedTextureMainCapabilities {
  /** 当前是否支持共享纹理 */
  supported: boolean;
  /** 不支持时的原因 */
  reason?: string;
  /** 主进程 pid */
  pid: number;
  /** 宿主加载的 hop 插件路径 */
  hop?: { addon: string };
  /** 宿主连接的 ingress 端点 */
  ingress?: { endpoint: string };
}

/** Host 进程身份（主进程只接受该 pid 的连接） */
export interface SharedTextureHostLink {
  /** Host 进程 pid */
  readonly pid: number;
}

/** 清理时携带的选项 */
export interface SharedTextureResetOptions {
  /** 是否紧随 GPU 进程退出（需要重新读取适配器） */
  gpuProcessGone?: boolean;
}

/** ingress 通知事件 */
export type SharedTextureIngressEvent =
  | {
      /** 帧事件 */
      type: 'frame';
      /** Host 请求编号 */
      requestId: number;
      /** 主进程本地纹理句柄（Windows NT handle / macOS IOSurfaceRef） */
      handle: Buffer;
      /** 帧宽（1..8192） */
      width: number;
      /** 帧高（1..8192） */
      height: number;
      /** 像素格式 */
      pixelFormat: 'bgra' | 'rgba';
      /** Host 元数据 JSON 文本（最多 4096 字节，无则为空串） */
      metadata: string;
    }
  | {
      /** 终止性错误 */
      type: 'error';
      /** 错误文本 */
      text: string;
    };

/** 主进程对单帧的回复 */
export type SharedTextureIngressReply =
  | { kind: 'delivered' }
  | { kind: 'failed'; error: string; referenceKept: boolean }
  | { kind: 'released' }
  | { kind: 'invalidated' };

/** 单个 Host 的 ingress 端点 */
export interface SharedTextureIngress {
  /** Host 的 hop 插件连接的端点名 */
  readonly endpoint: string;
  /** 向 Host 回复投递或结算结果 */
  reply(requestId: number, reply: SharedTextureIngressReply): void;
  /** 停止接受帧并关闭端点 */
  close(): Promise<void>;
}

/** 已加载 ingress 插件的操作面 */
export interface SharedTextureIngressBindings {
  /** 打开仅接受指定 pid 的端点 */
  open(peerPid: number, onEvent: (event: SharedTextureIngressEvent) => void): SharedTextureIngress;
  /** 释放一帧的主进程本地句柄 */
  release(handle: Buffer): void;
  /** 判断两个句柄是否指向同一纹理 */
  sameTexture(first: Buffer, second: Buffer): boolean;
  /** 读取 Windows 纹理所属适配器 LUID */
  adapterLuid(handle: Buffer): string | null;
}

/** 主进程发送给渲染层的纹理传输消息 */
export interface SharedTextureTransferMessage {
  /** 展示编号，渲染层回传导入结果与释放事件使用 */
  readonly id: number;
  /** Electron 共享纹理传输对象 */
  readonly transfer: Electron.SharedTextureTransfer;
  /** Host 元数据文本（无效时为空串） */
  readonly metadata: string;
}

/** 渲染层返回的导入结果 */
export type SharedTextureRendererImport =
  | Electron.SharedTextureSyncToken
  | { readonly error: string; readonly invalidated?: true };

/** 传输结算类型：渲染层已释放或文档已失效 */
export type SentSharedTextureSettlement = 'released' | 'invalidated';

/** 一次已发送纹理的生命周期句柄 */
export interface SentSharedTexture {
  /** 渲染层导入完成的 Promise（失败时拒绝） */
  readonly delivered: Promise<void>;
  /** 应用渲染层的导入结果（仅首次生效） */
  imported(result: SharedTextureRendererImport): void;
  /** 记录渲染层释放引用 */
  released(): void;
  /** 文档失效时立即以 invalidated 结算 */
  abandon(): void;
}

/** 渲染层暴露给页面的共享纹理桥 */
export interface SharedTextureClientExport {
  /** 注册唯一纹理消费者，返回取消函数 */
  onFrame(listener: (lease: SharedTextureLease) => void): () => void;
}

/** 渲染层持有的纹理租约 */
export interface SharedTextureLease {
  /** 可直接绘制的视频帧 */
  frame: VideoFrame;
  /** Host 发送的元数据（已解析） */
  metadata: unknown;
  /** 释放租约（GPU 使用完成后回传主进程） */
  release(): void;
}
