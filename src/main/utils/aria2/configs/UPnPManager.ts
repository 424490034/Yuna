import NatAPI from '@motrix/nat-api';
import { aria2Logger } from '../../logger';
import { PcpClient } from './PcpClient';
import type { NatCapabilities, NatPreferredProtocol } from '../settings/types';

type NatClientError = {
  message: string;
};

/** nat-api 映射参数 */
type NatMapOptions = {
  /** 公网端口 */
  publicPort: number;
  /** 内网端口 */
  privatePort?: number;
  /** 映射 TTL（秒） */
  ttl?: number;
  /** 协议，空表示同时映射 TCP/UDP */
  protocol?: 'UDP' | 'TCP' | null;
  /** 映射描述 */
  description?: string;
};

type NatClient = {
  map: (
    portOrOptions: number | NatMapOptions,
    callback: (err?: NatClientError) => void,
  ) => void;
  unmap: (port: number, callback: (err?: NatClientError) => void) => void;
  externalIp?: (callback: (err?: NatClientError, ip?: string) => void) => void;
  destroy: (callback?: () => void) => void;
};

/** NAT 能力：UPnP/NAT-PMP/PCP/STUN/端口可达性 */
export const NAT_CAPABILITIES: NatCapabilities = {
  upnp: true,
  natpmp: true,
  pcp: true,
  stun: true,
  portReachability: true,
  gatewayOverride: true,
  mappingTtl: true,
  mappingTtlRange: { min: 1200, max: 7200 },
};

/** 管理器配置 */
export interface UPnPManagerOptions {
  /** 映射 TTL（秒） */
  ttl: number;
  /** 手动网关，空字符串表示自动发现 */
  gateway: string;
  /** 首选协议 */
  preferredProtocol: NatPreferredProtocol;
}

/** 默认管理器配置 */
const DEFAULT_OPTIONS: UPnPManagerOptions = {
  ttl: 1200,
  gateway: '',
  preferredProtocol: 'auto',
};

/** UPnP客户端实例 */
let client: NatClient | null = null;
/** PCP 客户端实例 */
let pcpClient: PcpClient | null = null;
/** 端口映射状态记录 */
const mappingStatus: Record<number, boolean> = {};
/** 最近一次映射错误 */
let lastError = '';
/** 最近一次映射尝试时间 */
let lastAttemptAt = 0;

/**
 * 解析实际使用的协议配置
 * PCP 使用显式 RFC 6887 客户端；未选择 PCP 时继续使用 UPnP/NAT-PMP
 */
const resolveProtocol = (
  preferredProtocol: NatPreferredProtocol,
): { enablePMP: boolean; usePcp: boolean; note: string } => {
  switch (preferredProtocol) {
    case 'upnp':
      return { enablePMP: false, usePcp: false, note: '' };
    case 'natpmp':
      return { enablePMP: true, usePcp: false, note: '' };
    case 'pcp':
      return { enablePMP: false, usePcp: true, note: '' };
    default:
      return { enablePMP: true, usePcp: false, note: '' };
  }
};

/**
 * UPnP/NAT-PMP 端口映射管理器
 * 负责管理路由器的端口映射，用于 NAT 穿透
 */
export default class UPnPManager {
  /** 管理器配置选项 */
  options: UPnPManagerOptions;

  /** 当前已应用的配置签名 */
  private appliedSignature = '';

  /**
   * 构造函数
   * @param options 配置选项
   */
  constructor(options: Partial<UPnPManagerOptions> = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /**
   * 应用设置并重建客户端
   * 配置变化时销毁旧客户端，确保 TTL/网关/协议立即生效
   */
  applySettings(options: Partial<UPnPManagerOptions>): void {
    const next = { ...this.options, ...options };
    const signature = `${next.ttl}|${next.gateway}|${next.preferredProtocol}`;
    this.options = next;
    if (signature === this.appliedSignature) {
      return;
    }
    this.appliedSignature = signature;
    if (client || pcpClient) {
      this.closeClient();
    }
  }

  /**
   * 初始化客户端
   * 如果客户端已存在则跳过初始化
   */
  init() {
    if (client || pcpClient) {
      return;
    }

    const { enablePMP, usePcp, note } = resolveProtocol(
      this.options.preferredProtocol,
    );
    if (note) {
      lastError = note;
      aria2Logger.warn(`[Yuna-Aria2] ${note}`);
    }
    if (usePcp) {
      pcpClient = new PcpClient({
        gateway: this.options.gateway || undefined,
      });
      aria2Logger.info('[Yuna-Aria2] PCP port mapping enabled');
      return;
    }
    // ����NAT�ͻ��ˣ������Զ����²������ô��� TTL/����/Э��
    client = new NatAPI({
      autoUpdate: true,
      ttl: this.options.ttl,
      gateway: this.options.gateway || null,
      enablePMP,
    }) as NatClient;
  }

  /**
   * 映射端口到外网
   * @param port 要映射的端口号
   * @param ttl 可选 TTL，缺省使用管理器配置
   * @returns Promise，映射成功时resolve，失败时reject
   */
  map(port: number, ttl = this.options.ttl) {
    this.init();
    lastAttemptAt = Date.now();

    return new Promise((resolve, reject) => {
      aria2Logger.info('[Yuna-Aria2] UPnPManager port mapping: ', port);
      if (!port) {
        reject(new Error('[Yuna-Aria2] port was not specified'));
        return;
      }

      try {
        // 执行端口映射，同时映射 TCP/UDP
        if (pcpClient) {
          void pcpClient
            .map(port, Math.max(1, Math.floor(ttl / 1000)))
            .then((result) => {
              lastError = '';
              mappingStatus[port] = true;
              aria2Logger.info(
                `[Yuna-Aria2] PCP port ${port} mapped to ${result.externalIp}:${result.externalPort}`,
              );
              resolve(undefined);
            })
            .catch((error: Error) => {
              lastError = error.message;
              aria2Logger.warn(
                `[Yuna-Aria2] PCP map ${port} failed, error: `,
                error.message,
              );
              reject(error.message);
            });
          return;
        }
        client?.map(
          {
            publicPort: port,
            privatePort: port,
            ttl,
            description: 'Yuna Download',
          },
          (err) => {
            if (err) {
              lastError = err.message;
              aria2Logger.warn(
                `[Yuna-Aria2] UPnPManager map ${port} failed, error: `,
                err.message,
              );
              reject(err.message);
              return;
            }

            // 记录映射状态
            lastError = '';
            mappingStatus[port] = true;
            aria2Logger.info(
              `[Yuna-Aria2] UPnPManager port ${port} mapping succeeded`,
            );
            resolve(undefined);
          },
        );
      } catch (err) {
        reject((err as Error).message);
      }
    });
  }

  /**
   * 取消端口映射
   * @param port 要取消映射的端口号
   * @returns Promise，取消映射成功时resolve，失败时reject
   */
  unmap(port: number) {
    this.init();
    lastAttemptAt = Date.now();

    return new Promise((resolve, reject) => {
      aria2Logger.info('[Yuna-Aria2] UPnPManager port unmapping: ', port);
      if (!port) {
        reject(new Error('[Yuna-Aria2] port was not specified'));
        return;
      }

      // 如果端口未映射，直接返回成功
      if (!mappingStatus[port]) {
        resolve(undefined);
        return;
      }

      try {
        // 执行端口取消映射
        if (pcpClient) {
          void pcpClient
            .unmap(port)
            .then(() => {
              mappingStatus[port] = false;
              resolve(undefined);
            })
            .catch((error: Error) => {
              lastError = error.message;
              reject(error.message);
            });
          return;
        }
        client?.unmap(port, (err) => {
          if (err) {
            aria2Logger.warn(
              `[Yuna-Aria2] UPnPManager unmap ${port} failed, error: `,
              err,
            );
            reject(err.message);
            return;
          }

          aria2Logger.info(
            `[Yuna-Aria2] UPnPManager port ${port} unmapping succeeded`,
          );
          // 更新映射状态
          mappingStatus[port] = false;
          resolve(undefined);
        });
      } catch (err) {
        reject((err as Error).message);
      }
    });
  }

  /**
   * 获取端口映射状态
   * @returns 客户端状态、端口映射、最近错误与生效配置
   */
  getStatus() {
    return {
      clientActive: client !== null || pcpClient !== null,
      mappings: { ...mappingStatus },
      lastError,
      lastAttemptAt,
      preferredProtocol: this.options.preferredProtocol,
      mappingTtl: this.options.ttl,
      gateway: this.options.gateway,
    };
  }

  /**
   * 关闭UPnP客户端
   * 销毁客户端实例并清理资源
   */
  closeClient() {
    if (!client && !pcpClient) {
      return;
    }

    const current = client;
    const currentPcp = pcpClient;
    pcpClient = null;
    // 立即释放引用，避免重建客户端时复用旧配置
    client = null;
    Object.keys(mappingStatus).forEach((key) => {
      delete mappingStatus[Number(key)];
    });

    currentPcp?.close();
    try {
      // ���ٿͻ���ʵ��
      current?.destroy(() => undefined);
    } catch (err) {
      aria2Logger.warn('[Yuna-Aria2] close UPnP client fail', err);
    }
  }
}
