import fsp from 'node:fs/promises';
import path from 'node:path';
import { PluginError } from './errors';
import type { PluginLifecycleContext } from './lifecycleContext';
import { assertPackageDir } from './paths';

/**
 * 卸载插件
 * @param context 生命周期上下文
 * @param pluginId 插件标识
 */
export const uninstallPlugin = async (
  context: PluginLifecycleContext,
  pluginId: string,
): Promise<void> => {
  const entry = context.registry.get(pluginId);
  if (!entry) {
    throw new PluginError(
      'PLUGIN_NOT_INSTALLED',
      404,
      `插件未安装：${pluginId}`,
    );
  }
  assertPackageDir(
    context.paths.packageRoot,
    entry.record.packageDir,
    pluginId,
  );
  context.registry.unregister(pluginId);
  await fsp
    .rm(entry.record.packageDir, { recursive: true, force: true })
    .catch(() => undefined);
  await fsp
    .rm(path.join(context.paths.dataRoot, pluginId), {
      recursive: true,
      force: true,
    })
    .catch(() => undefined);
};
