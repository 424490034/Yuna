import Socks5Bridge from '../core/Socks5Bridge';
import type { Socks5BridgeStatus } from '../core/Socks5Bridge';
import {
  proxyToAria2Options,
  proxyToFetchUrl,
  proxyToUrl,
  isProxyUsable,
  type Aria2ProxyOptions,
} from './serializers';
import type { ProxySettings } from './types';

/**
 * 代理桥接管理器
 * 统一维护 SOCKS5 本地 HTTP 桥接，保证端口稳定与上游原子切换
 */
export class ProxyBridgeManager {
  /** 本地桥接 */
  private bridge: Socks5Bridge | null = null;
  /** 生命周期串行队列 */
  private lifecycle: Promise<void> = Promise.resolve();
  /** 最近错误 */
  private lastError = '';

  /**
   * 解析下载代理
   * @param settings 代理设置
   * @returns aria2 代理选项
   */
  resolveForDownload(
    settings: ProxySettings,
  ): Promise<Aria2ProxyOptions | null> {
    return this.runExclusive(async () => {
      if (settings.protocol !== 'socks5') {
        await this.reconcileLocked(settings);
        return proxyToAria2Options(settings);
      }
      if (!this.isUsable(settings, 'download')) {
        await this.reconcileLocked(settings);
        return null;
      }
      const bridge = await this.ensureBridgeLocked(settings);
      return {
        allProxy: bridge.getProxyUrl(),
        noProxy: settings.bypass.join(','),
      };
    });
  }

  /**
   * 解析 Tracker 抓取代理
   * @param settings 代理设置
   * @returns 代理 URL
   */
  resolveForFetch(settings: ProxySettings): Promise<string | null> {
    return this.runExclusive(async () => {
      if (settings.protocol !== 'socks5') {
        await this.reconcileLocked(settings);
        return proxyToFetchUrl(settings);
      }
      if (!this.isUsable(settings, 'updateTrackers')) {
        await this.reconcileLocked(settings);
        return null;
      }
      const bridge = await this.ensureBridgeLocked(settings);
      return bridge.getProxyUrl();
    });
  }

  /**
   * 按当前设置协调桥接生命周期
   * @param settings 代理设置
   */
  reconcile(settings: ProxySettings): Promise<void> {
    return this.runExclusive(() => this.reconcileLocked(settings));
  }

  /**
   * 关闭桥接
   */
  close(): Promise<void> {
    return this.runExclusive(async () => {
      const bridge = this.bridge;
      this.bridge = null;
      await bridge?.stop();
    });
  }

  /**
   * 读取桥接状态
   * @returns 状态
   */
  getStatus(): Socks5BridgeStatus {
    return (
      this.bridge?.getStatus() ?? {
        running: false,
        port: 0,
        proxyUrl: '',
        upstream: '',
        lastError: this.lastError,
        connections: 0,
      }
    );
  }

  /**
   * 判断作用域是否可用
   * @param settings 代理设置
   * @param scope 作用域
   * @returns 是否可用
   */
  private isUsable(
    settings: ProxySettings,
    scope: keyof ProxySettings['scopes'],
  ): boolean {
    return isProxyUsable(settings) && settings.scopes[scope];
  }

  /**
   * 判断是否需要桥接
   * @param settings 代理设置
   * @returns 是否需要桥接
   */
  private needsBridge(settings: ProxySettings): boolean {
    return (
      settings.protocol === 'socks5' &&
      (this.isUsable(settings, 'download') ||
        this.isUsable(settings, 'updateTrackers'))
    );
  }

  /**
   * 协调桥接生命周期
   * @param settings 代理设置
   */
  private async reconcileLocked(settings: ProxySettings): Promise<void> {
    if (!this.needsBridge(settings)) {
      const bridge = this.bridge;
      this.bridge = null;
      await bridge?.stop();
      return;
    }
    await this.ensureBridgeLocked(settings);
  }

  /**
   * 确保桥接已启动
   * @param settings 代理设置
   * @returns 桥接
   */
  private async ensureBridgeLocked(settings: ProxySettings): Promise<Socks5Bridge> {
    if (!this.bridge) {
      this.bridge = new Socks5Bridge();
      this.bridge.setStatusListener((status) => {
        this.lastError = status.lastError;
      });
    }
    try {
      await this.bridge.start(proxyToUrl(settings));
      this.lastError = '';
      return this.bridge;
    } catch (error) {
      this.lastError =
        error instanceof Error ? error.message : String(error);
      throw error;
    }
  }

  /**
   * 串行执行操作
   * @param operation 操作
   * @returns 结果
   */
  private runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.lifecycle.then(operation, operation);
    this.lifecycle = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
