import { rmSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { DownloadPluginInstalledState } from './externalTypes';
import { assertRecordDir } from './paths';
import type { ExternalPluginLifecycleContext } from './lifecycleShared';

/**
 * 卸载外部插件
 * @param context 生命周期上下文
 * @param id 插件标识
 */
export const uninstallExternalPlugin = (
  context: ExternalPluginLifecycleContext,
  id: string,
): void => {
  const { registry, store } = context;
  const state = store.load();
  const record = state.plugins[id];
  if (!record) {
    throw new Error(`插件未安装：${id}`);
  }
  assertRecordDir(context.packageRoot, record);
  const definition = registry.getDefinition(id);
  if (definition?.manifest.builtin) {
    throw new Error(`内置插件不能卸载：${id}`);
  }
  const nextState: DownloadPluginInstalledState = {
    version: 1,
    plugins: { ...state.plugins },
  };
  delete nextState.plugins[id];
  try {
    if (definition) {
      registry.unregister(id);
    }
    store.save(nextState);
  } catch (error) {
    if (definition && !registry.has(id)) {
      registry.register(definition);
    }
    throw error;
  }
  if (context.dataRoot) {
    try {
      rmSync(path.join(context.dataRoot, id), { recursive: true, force: true });
    } catch {
      // 数据清理失败不阻断卸载
    }
  }
  void fsp
    .rm(record.packageDir, { recursive: true, force: true })
    .catch(() => undefined);
};
