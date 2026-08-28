// info networkFilter：网络访问过滤（对齐 VS Code browser 网络策略简化版，零旧代码）
// info 定位：以「允许/拒绝」两个域名数组 + 总开关控制视图可访问的站点。
// info 语义：deny 优先于 allow；file:// 与无 authority 的 URL 始终放行；若 allow 列表非空则
// info 未命中的域名一律拒绝（含两列表都空的情况）。域名按小写缓存于定长 LRU 以加速重复判断。

import { EdgeNetworkCheckResult } from './types';

// info 过滤器配置（对接应用设置读写）
export interface EdgeNetworkFilterConfig {
  readonly allowed: readonly string[];
  readonly denied: readonly string[];
  readonly enabled?: boolean;
}

// info 网络过滤器：按 allow/deny 列表 + LRU 域名缓存判定 URL 是否允许
export class EdgeNetworkFilter {
  private allowSet = new Set<string>();
  private denySet = new Set<string>();
  private enabled: boolean;

  /** info LRU 缓存：url → 判定结果（Map 迭代序即访问序，最新在后） */
  private readonly cache = new Map<string, EdgeNetworkCheckResult>();
  private readonly cacheCapacity: number;

  constructor(config: EdgeNetworkFilterConfig, cacheCapacity = 256) {
    this.cacheCapacity = cacheCapacity;
    this.enabled = true;
    this.update(config);
  }

  // info 热更新配置（原地重建列表并清缓存；复用同一实例使已建服务/Tab 引用同步生效）
  // info @param config 最新的 allow/deny/enabled 配置
  update(config: EdgeNetworkFilterConfig): void {
    const allowSet = new Set<string>();
    for (const host of config.allowed) {
      allowSet.add(host.toLowerCase());
    }
    const denySet = new Set<string>();
    for (const host of config.denied) {
      denySet.add(host.toLowerCase());
    }
    this.allowSet = allowSet;
    this.denySet = denySet;
    this.enabled = config.enabled ?? true;
    // info 列表变更后旧判定全部失效
    this.cache.clear();
  }

  // info 判断 URL 是否允许访问（布尔形式）
  // info @param url 目标 URL
  // info @returns 是否允许
  isAllowed(url: URL): boolean {
    return this.checkUrl(url).allowed;
  }

  // info 判断 URL 是否允许访问（带原因，供前置拦截与导航展示）
  // info @param url 目标 URL
  // info @returns { allowed, reason? }
  checkUrl(url: URL): EdgeNetworkCheckResult {
    if (!this.enabled) {
      return this.cached(url, { allowed: true });
    }

    const host = url.hostname.toLowerCase();
    // info file:// 与无 authority（about:/data:/blob: 等）始终放行
    if (url.protocol === 'file:' || host === '') {
      return this.cached(url, { allowed: true });
    }

    // info deny 优先
    if (this.denySet.has(host)) {
      return this.cached(url, { allowed: false, reason: `blocked by deny list: ${host}` });
    }

    // info allow 命中放行
    if (this.allowSet.has(host)) {
      return this.cached(url, { allowed: true });
    }

    // info allow 列表非空（或两列表皆空）时，未命中一律拒绝
    return this.cached(url, {
      allowed: false,
      reason: this.allowSet.size === 0
        ? 'network filter active but no allow list configured'
        : `not in allow list: ${host}`,
    });
  }

  // info 写入 LRU 缓存并返回；命中 cache 时直接返回同一对象
  private cached(url: URL, fresh: EdgeNetworkCheckResult): EdgeNetworkCheckResult {
    const key = url.href;
    const hit = this.cache.get(key);
    if (hit) {
      // info 命中则刷新到最近使用的末尾
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    this.cache.set(key, fresh);
    if (this.cache.size > this.cacheCapacity) {
      // info 逐出最久未访问项（迭代序最前）
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) {
        this.cache.delete(oldest as string);
      }
    }
    return fresh;
  }

  // info 清空缓存（列表变更时调用以重算）
  invalidate(): void {
    this.cache.clear();
  }
}