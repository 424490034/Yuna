import { aria2Logger } from '../logger';
import { BUILTIN_DOWNLOAD_PLUGINS } from './builtin';
import { createExternalPluginManager } from './external';
import { emitDownloadPluginNotification } from './notifyHub';
import { createDownloadPluginRegistry } from './registry';
import type { DownloadPluginRegistry } from './registry';
import { createDownloadPluginStore } from './store';

/** 注册表单例 */
let registry: DownloadPluginRegistry | null = null;

/** 外部插件加载任务 */
let externalLoad: Promise<void> | null = null;

/**
 * 读取插件注册表
 * @returns 插件注册表
 */
export const getDownloadPluginRegistry = (): DownloadPluginRegistry => {
  if (!registry) {
    registry = createDownloadPluginRegistry({
      store: createDownloadPluginStore(),
      definitions: BUILTIN_DOWNLOAD_PLUGINS,
    });
  }
  return registry;
};

/**
 * 加载已安装外部插件
 * @param currentRegistry 插件注册表
 * @returns 加载任务
 */
const ensureExternalPluginsLoaded = (
  currentRegistry: DownloadPluginRegistry,
): Promise<void> => {
  if (!externalLoad) {
    externalLoad = createExternalPluginManager({
      registry: currentRegistry,
      notify: emitDownloadPluginNotification,
    })
      .sync()
      .then((result) => {
        result.failed.forEach((item) => {
          aria2Logger.warn(
            '[Yuna-Aria2] external download plugin load failed:',
            item.id,
            item.error,
          );
        });
        currentRegistry.pruneOrder();
      })
      .catch((error: unknown) => {
        aria2Logger.warn(
          '[Yuna-Aria2] external download plugin sync failed:',
          (error as Error).message,
        );
      });
  }
  return externalLoad;
};

/**
 * 读取插件注册表并等待外部插件加载完成
 * @returns 插件注册表
 */
export const getDownloadPluginRegistryAsync =
  async (): Promise<DownloadPluginRegistry> => {
    const currentRegistry = getDownloadPluginRegistry();
    await ensureExternalPluginsLoaded(currentRegistry);
    return currentRegistry;
  };

/** 释放插件注册表 */
export const disposeDownloadPluginRegistry = (): void => {
  externalLoad = null;
  registry = null;
};
