import type { ProxyBridgeManager } from './bridgeManager';
import {
  proxyToElectronConfig,
  proxyToUrl,
  type ElectronProxyConfig,
} from './serializers';
import type { DownloadProxyApplyResult, ProxySettings } from './types';

/** 代理应用报告 */
export interface ProxyApplyReport {
  /** 下载代理结果 */
  result: DownloadProxyApplyResult;
  /** 应用更新代理 */
  updateAppProxy: string | null;
  /** Tracker 更新代理 */
  updateTrackersProxy: string | null;
}

/** 代理应用依赖 */
export interface ProxyApplierDeps {
  /** 应用下载代理 */
  applyDownloadProxy: (
    options: { allProxy: string; noProxy: string } | null,
  ) => Promise<boolean>;
  /** 使 Tracker 代理缓存失效 */
  invalidateTrackerProxy: () => void;
  /** 代理桥接 */
  bridge: ProxyBridgeManager;
  /** 应用 Electron 代理 */
  applyUpdateAppProxy?: (
    config: ElectronProxyConfig | null,
  ) => Promise<void>;
}

/**
 * 判断作用域是否需要重新应用
 * @param previous 旧设置
 * @param next 新设置
 * @param scope 作用域
 * @returns 是否需要应用
 */
const isScopeDirty = (
  previous: ProxySettings,
  next: ProxySettings,
  scope: keyof ProxySettings['scopes'],
): boolean => {
  if (previous.scopes[scope] !== next.scopes[scope]) {
    return true;
  }
  if (!next.scopes[scope] && !previous.scopes[scope]) {
    return false;
  }
  return (
    previous.enabled !== next.enabled ||
    previous.protocol !== next.protocol ||
    previous.host !== next.host ||
    previous.port !== next.port ||
    previous.user !== next.user ||
    previous.password !== next.password ||
    JSON.stringify(previous.bypass) !== JSON.stringify(next.bypass)
  );
};

/**
 * 代理应用器
 * 负责下载、应用更新、Tracker 更新三个作用域的协调
 */
export class ProxyApplier {
  /**
   * 构造应用器
   * @param deps 依赖
   */
  constructor(private readonly deps: ProxyApplierDeps) {}

  /**
   * 应用代理变更
   * @param previous 旧设置
   * @param next 新设置
   * @returns 应用报告
   */
  async apply(
    previous: ProxySettings,
    next: ProxySettings,
  ): Promise<ProxyApplyReport> {
    // 即使仅 Tracker 作用域变化也先协调桥接，避免监听器脱离设置存活
    await this.deps.bridge.reconcile(next);
    let result: DownloadProxyApplyResult = { downloadProxy: 'unchanged' };
    let updateAppProxy: string | null = null;
    let updateTrackersProxy: string | null = null;

    if (isScopeDirty(previous, next, 'download')) {
      const options = await this.deps.bridge.resolveForDownload(next);
      const applied = await this.deps.applyDownloadProxy(options);
      result = applied
        ? { downloadProxy: 'applied', appliedProxy: options }
        : { downloadProxy: 'unavailable' };
    }

    if (isScopeDirty(previous, next, 'updateApp')) {
      const config = proxyToElectronConfig(next);
      if (this.deps.applyUpdateAppProxy) {
        await this.deps.applyUpdateAppProxy(config);
      }
      updateAppProxy = config ? proxyToUrl(next) : null;
    }

    if (isScopeDirty(previous, next, 'updateTrackers')) {
      updateTrackersProxy = await this.deps.bridge.resolveForFetch(next);
      this.deps.invalidateTrackerProxy();
    }

    return { result, updateAppProxy, updateTrackersProxy };
  }

  /**
   * 全量应用当前设置
   * @param current 当前设置
   * @returns 应用报告
   */
  async applyAll(current: ProxySettings): Promise<ProxyApplyReport> {
    await this.deps.bridge.reconcile(current);
    const options = await this.deps.bridge.resolveForDownload(current);
    const applied = await this.deps.applyDownloadProxy(options);
    const config = proxyToElectronConfig(current);
    if (this.deps.applyUpdateAppProxy) {
      await this.deps.applyUpdateAppProxy(config);
    }
    const updateTrackersProxy = await this.deps.bridge.resolveForFetch(current);
    this.deps.invalidateTrackerProxy();
    return {
      result: applied
        ? { downloadProxy: 'applied', appliedProxy: options }
        : { downloadProxy: 'unavailable' },
      updateAppProxy: config ? proxyToUrl(current) : null,
      updateTrackersProxy,
    };
  }
}
