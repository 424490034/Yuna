import { aria2Logger } from '../../logger';
import type { DownloadPluginRegistry } from '../registryTypes';
import type { DownloadPluginNotifyEvent } from '../types';
import { buildExternalPluginDefinition } from './definition';
import type { DownloadPluginSyncResult } from './externalTypes';
import { readInstalledManifest } from './packageReader';
import { assertRecordDir } from './paths';
import type { ExternalPluginRecordStore } from './recordStore';

/** 同步已安装的外部插件 */
export const syncInstalledPlugins = async ({
  registry,
  store,
  packageRoot,
  notify,
}: {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 安装记录存储 */
  store: ExternalPluginRecordStore;
  /** 插件包根目录 */
  packageRoot: string;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
}): Promise<DownloadPluginSyncResult> => {
  const state = store.load();
  const loaded: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];
  let changed = false;

  for (const [id, record] of Object.entries(state.plugins)) {
    try {
      assertRecordDir(packageRoot, record);
      if (registry.has(id)) {
        throw new Error(`插件标识与已注册插件冲突：${id}`);
      }
      const manifest = await readInstalledManifest(record.packageDir);
      if (manifest.id !== id) {
        throw new Error(`安装记录与插件清单标识不一致：${id}`);
      }
      registry.register(
        buildExternalPluginDefinition(manifest, {
          registry,
          packageDir: record.packageDir,
          notify,
        }),
      );
      if (record.lastError !== undefined) {
        record.lastError = undefined;
        changed = true;
      }
      loaded.push(id);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);
      failed.push({ id, error: message });
      if (record.lastError !== message) {
        record.lastError = message;
        changed = true;
      }
      aria2Logger.warn(
        '[Yuna-Aria2] load external download plugin failed:',
        id,
        message,
      );
    }
  }

  if (changed) {
    store.save(state);
  }
  return { loaded, failed };
};
