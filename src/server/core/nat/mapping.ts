import NatAPI from '@motrix/nat-api';
import { PcpClient } from '../../../main/utils/aria2/configs/PcpClient';
import type { NatSettings } from '../../../main/utils/aria2/settings/types';
import type { NatMappingStatusView } from '../../../main/utils/aria2/natDiagnostics/types';
import { logInfo, logWarn } from '../../logger';

/** nat-api 映射参数 */
interface NatMapOptions {
  /** 公网端口 */
  publicPort: number;
  /** 内网端口 */
  privatePort?: number;
  /** 映射 TTL（秒） */
  ttl?: number;
  /** 映射说明 */
  description?: string;
}

/** nat-api 客户端错误 */
interface NatClientError {
  /** 错误信息 */
  message: string;
}

/** nat-api 客户端接口 */
interface NatClient {
  /** 建立映射 */
  map(
    options: NatMapOptions,
    callback: (error?: NatClientError) => void,
  ): void;
  /** 取消映射 */
  unmap(port: number, callback: (error?: NatClientError) => void): void;
  /** 释放客户端 */
  destroy(callback?: () => void): void;
}

/** nat-api 构造器 */
type NatClientConstructor = new (options: {
  autoUpdate: boolean;
  ttl: number;
  gateway: string | null;
  enablePMP: boolean;
}) => NatClient;

/** nat-api 构造器 */
const NatAPIConstructor = NatAPI as unknown as NatClientConstructor;

/** 端口映射状态 */
const mappingStatus: Record<number, boolean> = {};

/** NAT 映射清理间隔（毫秒） */
const CLEANUP_INTERVAL_MS = 30_000;

/**
 * Headless NAT 端口映射
 * 直接使用 nat-api/PCP 建立公网端口映射，不依赖 Electron 运行时
 */
export class HeadlessNatMapping {
  /** nat-api 客户端 */
  private client: NatClient | null = null;
  /** PCP 客户端 */
  private pcpClient: PcpClient | null = null;
  /** 当前配置签名 */
  private signature = '';
  /** 最近一次错误 */
  private lastError = '';
  /** 最近一次尝试时间 */
  private lastAttemptAt = 0;
  /** 当前映射端口 */
  private ports: number[] = [];
  /** 清理定时器 */
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly getSettings: () => NatSettings) {}

  /**
   * 应用配置，配置变化时重建客户端
   * @param settings NAT 设置
   */
  applySettings(settings: NatSettings): void {
    const signature = [
      settings.preferredProtocol,
      settings.mappingTtl,
      settings.gateway,
      settings.enabled ? '1' : '0',
    ].join('|');
    if (signature === this.signature) {
      return;
    }
    this.signature = signature;
    this.close();
    if (settings.enabled) {
      this.init(settings);
    }
  }

  /**
   * 初始化映射客户端
   * @param settings NAT 设置
   */
  private init(settings: NatSettings): void {
    if (settings.preferredProtocol === 'pcp') {
      this.pcpClient = new PcpClient({
        gateway: settings.gateway || undefined,
      });
      logInfo('NAT PCP client initialized');
      return;
    }
    this.client = new NatAPIConstructor({
      autoUpdate: true,
      ttl: Math.max(1200, Math.floor(settings.mappingTtl)),
      gateway: settings.gateway || null,
      enablePMP: settings.preferredProtocol !== 'upnp',
    });
    logInfo('NAT UPnP/NAT-PMP client initialized');
  }

  /**
   * 建立端口映射
   * @param ports 端口列表
   */
  async mapPorts(ports: readonly number[]): Promise<void> {
    const settings = this.getSettings();
    this.applySettings(settings);
    this.ports = [...new Set(ports.filter((port) => Number.isInteger(port) && port > 0))];
    this.lastAttemptAt = Date.now();
    if (!settings.enabled || this.ports.length === 0) {
      return;
    }
    for (const port of this.ports) {
      await this.mapPort(port, settings.mappingTtl);
    }
  }

  /**
   * 映射单个端口
   * @param port 端口
   * @param ttl 映射 TTL（秒）
   */
  private async mapPort(port: number, ttl: number): Promise<void> {
    if (this.pcpClient) {
      const result = await this.pcpClient.map(
        port,
        Math.max(1, Math.floor(ttl / 1000)),
      );
      mappingStatus[port] = true;
      logInfo(`NAT PCP mapped ${port} to ${result.externalIp}:${result.externalPort}`);
      return;
    }
    const client = this.client;
    if (!client) {
      throw new Error('NAT client is not initialized');
    }
    await new Promise<void>((resolve, reject) => {
      client.map(
        {
          publicPort: port,
          privatePort: port,
          ttl,
          description: 'Yuna Download',
        },
        (error) => {
          if (error) {
            this.lastError = error.message;
            reject(new Error(error.message));
            return;
          }
          this.lastError = '';
          mappingStatus[port] = true;
          resolve();
        },
      );
    });
  }

  /**
   * 刷新当前端口映射
   */
  async refresh(): Promise<void> {
    await this.mapPorts(this.ports);
  }

  /**
   * 获取映射状态
   * @returns 映射状态
   */
  getStatus(): NatMappingStatusView {
    const settings = this.getSettings();
    return {
      clientActive: this.client !== null || this.pcpClient !== null,
      mappings: { ...mappingStatus },
      lastError: this.lastError,
      lastAttemptAt: this.lastAttemptAt,
      gateway: settings.gateway,
      mappingTtl: settings.mappingTtl,
      preferredProtocol: settings.preferredProtocol,
    };
  }

  /**
   * 释放客户端与定时器
   */
  close(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const client = this.client;
    const pcpClient = this.pcpClient;
    this.client = null;
    this.pcpClient = null;
    Object.keys(mappingStatus).forEach((key) => {
      delete mappingStatus[Number(key)];
    });
    pcpClient?.close();
    try {
      client?.destroy(() => undefined);
    } catch (error) {
      logWarn(
        `NAT client close failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * 启动周期清理
   */
  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      if (this.getSettings().enabled && this.ports.length > 0) {
        void this.refresh().catch((error: unknown) => {
          this.lastError =
            error instanceof Error ? error.message : String(error);
        });
      }
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }
}
