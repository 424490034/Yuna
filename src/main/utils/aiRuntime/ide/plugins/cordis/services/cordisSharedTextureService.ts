/**
 * 宿主侧共享纹理服务：维护唯一占用声明（claim）与到主进程 ingress 的原生连接。
 * 宿主与主进程同进程，能力与适配器查询直接落到呈现器，不经过子进程消息通道。
 */
import { createRequire } from 'node:module';
import type { Context } from '@deepseek-ai/cordis';
import type {
  SharedTexture as SharedTextureBase,
  SharedTextureCapabilities,
  SharedTextureClaim,
  SharedTextureNativeSink,
} from '@deepseek-ai/dsh-shared-texture';
import { aiLogger } from '../../../../../logger';
import type {
  SharedTextureHostRequest,
  SharedTextureMainCapabilities,
} from '../../../../../sharedTexture/types';

/** 主进程控制调用（能力查询与适配器读取） */
export type SharedTextureControlRequest = (
  request: SharedTextureHostRequest,
  timeoutMs: number,
) => Promise<unknown>;

/** 宿主共享纹理基类构造签名 */
export type SharedTextureBaseConstructor = new (ctx: Context) => SharedTextureBase;

/** 原生 hop 插件导出面 */
interface HopNative {
  /** 连接主进程 ingress；连接意外结束时调用 onEvent 一次 */
  connect(endpoint: string, onEvent: (event: { type: 'disconnected' }) => void): { native: object; sink: object };
  /** 关闭连接（幂等） */
  close(native: object): void;
}

/** 一条到主进程 ingress 的 hop 连接 */
export interface SharedTextureHopConnection {
  /** 同进程原生插件据此提交帧的原生对象 */
  readonly sink: SharedTextureNativeSink;
  /** 主动结束连接，不触发断开回调 */
  close(): void;
}

/** 已加载 hop 插件的操作面 */
export interface SharedTextureHopAddon {
  /** 连接指定 ingress 端点 */
  connect(endpoint: string, onDisconnect: () => void): SharedTextureHopConnection;
}

/** 已建立的主进程连接及其能力快照 */
interface HostConnection {
  /** 建立连接时的主进程能力 */
  readonly desktop: SharedTextureMainCapabilities;
  /** hop 连接 */
  readonly hop: SharedTextureHopConnection;
}

/** 主进程返回的适配器 LUID 文本格式（两段不带前导零的小写十六进制） */
const ADAPTER_LUID = /^[0-9a-f]{1,8}:[0-9a-f]{1,8}$/;

/**
 * 加载主进程能力中声明的 hop 插件。
 * @param addonPath - hop 插件绝对路径
 * @returns hop 操作面；缺少路径或加载失败时抛出
 */
export function loadSharedTextureHop(addonPath: string | undefined): SharedTextureHopAddon {
  if (addonPath === undefined) {
    throw new Error('桌面未提供共享纹理 hop 插件');
  }
  // 通过当前模块解析原生插件
  const addon = createRequire(__filename)(addonPath) as HopNative;
  return {
    connect(endpoint, onDisconnect) {
      /** 连接是否已关闭 */
      let closed = false;
      /** 一次性关闭原生连接 */
      const end = (): void => {
        closed = true;
        addon.close(native);
      };
      // 建立原生连接
      const { native, sink } = addon.connect(endpoint, () => {
        if (closed) {
          return;
        }
        end();
        onDisconnect();
      });
      return {
        sink: sink as SharedTextureNativeSink,
        close() {
          if (!closed) {
            end();
          }
        },
      };
    },
  };
}

/** 将未知值断言为对象记录 */
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('无效的共享纹理主进程应答');
  }
  return value as Record<string, unknown>;
}

/** 校验主进程能力应答字段 */
function parseCapabilities(value: unknown): SharedTextureMainCapabilities {
  // 原始应答对象
  const raw = record(value);
  const { supported, reason, pid, hop, ingress } = raw;
  if (
    typeof supported !== 'boolean'
    || (reason !== undefined && typeof reason !== 'string')
    || typeof pid !== 'number'
    || !Number.isSafeInteger(pid)
    || pid < 1
    || (hop !== undefined && (typeof record(hop).addon !== 'string' || record(hop).addon === ''))
    || (ingress !== undefined
      && (typeof record(ingress).endpoint !== 'string' || record(ingress).endpoint === ''))
  ) {
    throw new Error('无效的共享纹理主进程能力');
  }
  return {
    supported,
    pid,
    ...(reason === undefined ? {} : { reason }),
    ...(hop === undefined ? {} : { hop: { addon: record(hop).addon as string } }),
    ...(ingress === undefined ? {} : { ingress: { endpoint: record(ingress).endpoint as string } }),
  };
}

/**
 * 构造共享纹理服务类（注入基类与控制调用，便于测试）。
 * @param Base - 共享纹理抽象基类
 * @param request - 主进程控制调用
 * @param loadHop - hop 插件加载器
 * @param platform - 平台标识（默认当前平台）
 * @returns 可实例化的共享纹理服务构造器
 */
export function createSharedTextureServiceConstructor(
  Base: SharedTextureBaseConstructor,
  request: SharedTextureControlRequest,
  loadHop: (path: string | undefined) => SharedTextureHopAddon,
  platform: NodeJS.Platform = process.platform,
): SharedTextureBaseConstructor {
  return class HostSharedTextureService extends Base {
    /** 已加载的 hop 插件与路径缓存 */
    private hopCache: { addon: SharedTextureHopAddon; path: string } | undefined;
    /** 当前到主进程的连接 */
    private connection: HostConnection | undefined;
    /** 进行中的连接尝试 */
    private connecting: Promise<HostConnection> | undefined;
    /** 是否已关闭 */
    private closed = false;
    /** 当前的唯一占用声明 */
    private claimed: SharedTextureClaim | undefined;

    constructor(ctx: Context) {
      super(ctx);
      // 服务生命周期结束：关闭连接并拒绝后续请求
      ctx.effect(() => () => {
        this.closed = true;
        if (this.connection !== undefined) {
          this.drop(this.connection);
        }
      }, 'yuna-shared-texture.dispose()');
    }

    /** 读取主进程能力（含内部连接字段） */
    private async queryCapabilities(timeoutMs: number): Promise<SharedTextureMainCapabilities> {
      return parseCapabilities(await request({ op: 'capabilities' }, timeoutMs));
    }

    /** 每次查询后按连接是否过期决定是否丢弃缓存连接 */
    private async capabilities(timeoutMs: number): Promise<SharedTextureCapabilities> {
      // 当前主进程能力
      const { supported, reason, pid, ingress } = await this.queryCapabilities(timeoutMs);
      // 当前缓存连接
      const connection = this.connection;
      const changed = !supported
        || connection?.desktop.pid !== pid
        || connection.desktop.ingress?.endpoint !== ingress?.endpoint;
      if (connection !== undefined && changed) {
        this.drop(connection);
      }
      return { supported, ...(reason === undefined ? {} : { reason }) };
    }

    /** 取缓存连接或新建连接（并发调用共享同一次尝试） */
    private connected(timeoutMs: number): Promise<HostConnection> {
      if (this.closed) {
        return Promise.reject(new Error('共享纹理服务已关闭'));
      }
      if (this.connection !== undefined) {
        return Promise.resolve(this.connection);
      }
      this.connecting ??= this.connect(timeoutMs).finally(() => {
        this.connecting = undefined;
      });
      return this.connecting;
    }

    /** 建立到主进程 ingress 的原生连接 */
    private async connect(timeoutMs: number): Promise<HostConnection> {
      // 当前主进程能力
      const desktop = await this.queryCapabilities(timeoutMs);
      if (this.closed) {
        throw new Error('共享纹理服务已关闭');
      }
      if (!desktop.supported) {
        throw new Error(`共享纹理不可用: ${desktop.reason ?? 'unsupported'}`);
      }
      if (desktop.hop === undefined || desktop.ingress === undefined) {
        throw new Error('主进程未提供共享纹理 hop 插件或 ingress 端点');
      }
      if (this.hopCache?.path !== desktop.hop.addon) {
        this.hopCache = { addon: loadHop(desktop.hop.addon), path: desktop.hop.addon };
      }
      // 新连接引用（断开回调比对当前连接）
      const holder: { connection?: HostConnection } = {};
      const hop = this.hopCache.addon.connect(desktop.ingress.endpoint, () => {
        if (holder.connection !== undefined && this.connection === holder.connection) {
          this.connection = undefined;
        }
      });
      holder.connection = { desktop, hop };
      this.connection = holder.connection;
      return holder.connection;
    }

    /** 丢弃指定缓存连接 */
    private drop(connection: HostConnection): void {
      if (this.connection !== connection) {
        return;
      }
      this.connection = undefined;
      connection.hop.close();
    }

    /** 读取 Windows 合成器适配器 LUID（其他平台直接返回 null） */
    private async adapterLuid(timeoutMs: number): Promise<string | null> {
      if (platform !== 'win32') {
        return null;
      }
      // 主进程返回的适配器读数
      const value = await request({ op: 'adapter-luid', timeoutMs }, timeoutMs);
      if (value !== null && (typeof value !== 'string' || !ADAPTER_LUID.test(value))) {
        throw new Error('无效的共享纹理适配器标识');
      }
      return value;
    }

    override claim(): SharedTextureClaim {
      if (this.claimed !== undefined) {
        throw new Error('共享纹理已被其他消费者占用');
      }
      const held = (): void => {
        if (this.claimed !== claim) {
          throw new Error('共享纹理占用已释放');
        }
      };
      /** 已交付原生 sink 的连接集合（声明结束时统一关闭） */
      const sinks = new Set<HostConnection>();
      // 唯一占用声明
      const claim: SharedTextureClaim = {
        capabilities: async (timeoutMs) => {
          held();
          return this.capabilities(timeoutMs);
        },
        nativeSink: async (timeoutMs) => {
          held();
          const connection = await this.connected(timeoutMs);
          held();
          sinks.add(connection);
          return connection.hop.sink;
        },
        adapterLuid: async (timeoutMs) => {
          held();
          return this.adapterLuid(timeoutMs);
        },
        release: () => {
          void release();
        },
      };
      // 作用域销毁时自动释放声明
      const release = this.ctx.effect(() => {
        this.claimed = claim;
        return () => {
          this.claimed = undefined;
          for (const connection of sinks) {
            this.drop(connection);
          }
        };
      }, 'sharedTexture.claim()');
      return claim;
    }
  };
}

/**
 * 在根 Context 上挂载共享纹理服务与帧转发接收器路径。
 * @param ctx - cordis 根 Context
 */
export async function mountSharedTextureHostServices(ctx: Context): Promise<void> {
  try {
    // 官方共享纹理抽象基类（纯 ESM，动态导入）
    const sharedTextureModule = await import(/* @vite-ignore */ '@deepseek-ai/dsh-shared-texture') as {
      SharedTexture?: unknown;
    };
    if (typeof sharedTextureModule.SharedTexture !== 'function') {
      throw new Error('共享纹理基类缺失');
    }
    // 主进程控制调用（动态引入以隔离 electron 依赖）
    const { requestSharedTextureControl } = await import('../../../../../sharedTexture/runtime');
    const ServiceClass = createSharedTextureServiceConstructor(
      sharedTextureModule.SharedTexture as SharedTextureBaseConstructor,
      requestSharedTextureControl,
      loadSharedTextureHop,
    );
    new ServiceClass(ctx);
  } catch (error) {
    // 基类或主进程模块不可用时保持未提供状态，消费方自行降级
    aiLogger.warn(
      `[cordis] sharedTexture 服务挂载失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      const [{ frameForwardingReceiverAddonPath }] = await Promise.all([
        import('../../../../../sharedTexture/addonPaths'),
      ]);
      const provide = (ctx as unknown as { provide?: (key: string, value: unknown) => unknown }).provide;
      if (typeof provide === 'function') {
        provide.call(ctx, 'desktopFrameReceiver', { path: frameForwardingReceiverAddonPath() });
      }
    } catch (error) {
      aiLogger.warn(
        `[cordis] desktopFrameReceiver 提供失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

