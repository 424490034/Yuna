/**
 * pluginToggle — 插件启停分流（omp 等价层，蓝本 toggle.ts L5-L20）
 *
 * 按插件名是否属于市场 ID 集分流：
 * 市场插件走注册表动作（marketplace 承接：注册表 enabled + lockfile 双写），
 * npm/本地插件走直接开关（lockfile 直接写 enabled）。
 * 分流判定与 CLI 同优先级：市场名单命中优先。
 */

/** 启停分流入参（动作由宿主注入，保持本层无 electron 依赖） */
export interface SetInstalledPluginEnabledOptions {
  /** 目标启用状态 */
  enabled: boolean;
  /** 市场插件 ID 集合（name@marketplace 或裸名均可） */
  marketplaceIds: ReadonlySet<string>;
  /** 市场条目启停动作（注册表写 + lockfile 状态写） */
  onMarketplace: (enabled: boolean) => Promise<void>;
  /** npm/本地条目启停动作（lockfile 直接写） */
  onNpm: (enabled: boolean) => Promise<void>;
}

/**
 * 按蓝本分流语义启停插件：市场名单命中走市场动作，否则走 npm 直接开关。
 */
export async function setInstalledPluginEnabled(name: string, options: SetInstalledPluginEnabledOptions): Promise<void> {
  if (options.marketplaceIds.has(name)) {
    await options.onMarketplace(options.enabled);
    return;
  }
  await options.onNpm(options.enabled);
}
