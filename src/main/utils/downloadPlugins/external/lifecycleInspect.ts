import type { PluginConsentPreview, PluginGrantsMap } from '../types';
import { assertEngineCompatibility } from './compatibility';
import {
  buildPreview,
  readPackageForInspection,
  resolvePreviousSnapshot,
  type ExternalPluginLifecycleContext,
} from './lifecycleShared';

/**
 * 预检安装权限差异
 * @param context 生命周期上下文
 * @param sourcePath 来源路径
 * @param grants 授予补丁
 * @returns 权限确认预览
 */
export const inspectInstallExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  sourcePath: string,
  grants?: PluginGrantsMap,
): Promise<PluginConsentPreview> => {
  const pkg = await readPackageForInspection(context, sourcePath);
  assertEngineCompatibility(pkg.manifest);
  return buildPreview({
    manifest: pkg.manifest,
    previousSnapshot: null,
    previousGrants: undefined,
    grantsPatch: grants,
  });
};

/**
 * 预检更新权限差异
 * @param context 生命周期上下文
 * @param input 更新预检参数
 * @returns 权限确认预览
 */
export const inspectUpdateExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  input: {
    id: string;
    sourcePath: string;
    grants?: PluginGrantsMap;
  },
): Promise<PluginConsentPreview> => {
  const { id, sourcePath, grants } = input;
  const previous = context.store.load().plugins[id];
  if (!previous) {
    throw new Error(`插件未安装：${id}`);
  }
  const pkg = await readPackageForInspection(context, sourcePath);
  if (pkg.manifest.id !== id) {
    throw new Error(`更新包标识不匹配：${pkg.manifest.id} ≠ ${id}`);
  }
  assertEngineCompatibility(pkg.manifest);
  return buildPreview({
    manifest: pkg.manifest,
    previousSnapshot: resolvePreviousSnapshot(context.registry, previous),
    previousGrants: previous.grants,
    grantsPatch: grants,
  });
};
