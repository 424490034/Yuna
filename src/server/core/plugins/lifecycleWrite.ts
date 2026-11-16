import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  assertHeadlessEngineCompatibility,
  compareVersions,
} from './compatibility';
import { PluginError, toPluginError } from './errors';
import {
  assertTrustRoot,
  type PluginLifecycleContext,
} from './lifecycleContext';
import {
  assertConsent,
  buildRecord,
  readPackage,
  safeBuildConsent,
} from './lifecycleSupport';
import {
  assertPackageDir,
  pathExists,
  resolvePackageDir,
} from './paths';
import { toPluginDescriptor } from './registryState';
import type {
  PluginInstallOptions,
  PluginInstallResult,
} from './types';

/**
 * 安装插件
 * @param context 生命周期上下文
 * @param sourcePath 来源路径
 * @param options 安装选项
 * @returns 安装结果
 */
export const installPlugin = async (
  context: PluginLifecycleContext,
  sourcePath: string,
  options: PluginInstallOptions = {},
): Promise<PluginInstallResult> => {
  assertTrustRoot(context);
  const pkg = await readPackage(context, sourcePath);
  try {
    try {
      assertHeadlessEngineCompatibility(pkg.manifest, context.hostVersion);
    } catch (error) {
      throw new PluginError(
        'PLUGIN_ENGINE_INCOMPATIBLE',
        400,
        error instanceof Error ? error.message : String(error),
      );
    }
    if (context.registry.has(pkg.manifest.id)) {
      throw new PluginError(
        'PLUGIN_ALREADY_INSTALLED',
        409,
        `插件已安装：${pkg.manifest.id}`,
      );
    }
    const preview = safeBuildConsent(
      pkg.manifest,
      null,
      undefined,
      options.grants,
    );
    assertConsent(preview, options);
    const targetDir = resolvePackageDir(
      context.paths.packageRoot,
      pkg.manifest.id,
      pkg.manifest.version,
    );
    if (await pathExists(targetDir)) {
      throw new PluginError(
        'PLUGIN_VERSION_CONFLICT',
        409,
        `插件版本目录已存在：${pkg.manifest.id}@${pkg.manifest.version}`,
      );
    }
    await fsp.mkdir(path.dirname(targetDir), { recursive: true });
    await fsp.rename(pkg.stagingDir, targetDir);
    const record = buildRecord({
      manifest: pkg.manifest,
      source: { ...pkg, packageDir: targetDir },
      grants: preview.grants,
      timestamp: context.now(),
      owner: options.owner,
    });
    try {
      context.registry.register({
        manifest: pkg.manifest,
        record,
        enabled: pkg.manifest.enabled,
        config: {},
        storage: {},
        logs: [],
      });
    } catch (error) {
      await fsp.rm(targetDir, { recursive: true, force: true });
      throw toPluginError(error);
    }
    const plugin = context.registry.get(pkg.manifest.id);
    if (!plugin) {
      throw new PluginError('PLUGIN_NOT_FOUND', 500, '插件注册失败');
    }
    return { plugin: toPluginDescriptor(plugin), record };
  } finally {
    await fsp
      .rm(pkg.stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
};

/**
 * 更新插件
 * @param context 生命周期上下文
 * @param pluginId 插件标识
 * @param sourcePath 来源路径
 * @param options 更新选项
 * @returns 更新结果
 */
export const updatePlugin = async (
  context: PluginLifecycleContext,
  pluginId: string,
  sourcePath: string,
  options: PluginInstallOptions = {},
): Promise<PluginInstallResult> => {
  assertTrustRoot(context);
  const previous = context.registry.get(pluginId);
  if (!previous) {
    throw new PluginError(
      'PLUGIN_NOT_INSTALLED',
      404,
      `插件未安装：${pluginId}`,
    );
  }
  assertPackageDir(
    context.paths.packageRoot,
    previous.record.packageDir,
    pluginId,
  );
  const pkg = await readPackage(context, sourcePath);
  try {
    if (pkg.manifest.id !== pluginId) {
      throw new PluginError(
        'PLUGIN_INVALID_MANIFEST',
        400,
        `更新包标识不匹配：${pkg.manifest.id} ≠ ${pluginId}`,
      );
    }
    try {
      assertHeadlessEngineCompatibility(pkg.manifest, context.hostVersion);
    } catch (error) {
      throw new PluginError(
        'PLUGIN_ENGINE_INCOMPATIBLE',
        400,
        error instanceof Error ? error.message : String(error),
      );
    }
    if (
      compareVersions(pkg.manifest.version, previous.manifest.version) <= 0
    ) {
      throw new PluginError(
        'PLUGIN_VERSION_CONFLICT',
        409,
        `更新版本必须高于已安装版本：${pkg.manifest.version} ≤ ${previous.manifest.version}`,
      );
    }
    const preview = safeBuildConsent(
      pkg.manifest,
      previous.manifest,
      previous.record.grants,
      options.grants,
    );
    assertConsent(preview, options);
    const targetDir = resolvePackageDir(
      context.paths.packageRoot,
      pluginId,
      pkg.manifest.version,
    );
    if (await pathExists(targetDir)) {
      throw new PluginError(
        'PLUGIN_VERSION_CONFLICT',
        409,
        `插件版本目录已存在：${pluginId}@${pkg.manifest.version}`,
      );
    }
    await fsp.mkdir(path.dirname(targetDir), { recursive: true });
    await fsp.rename(pkg.stagingDir, targetDir);
    const record = buildRecord({
      manifest: pkg.manifest,
      source: { ...pkg, packageDir: targetDir },
      grants: preview.grants,
      timestamp: context.now(),
      owner: {
        id: previous.record.ownerId,
        tenantId: previous.record.tenantId,
      },
    });
    record.installedAt = previous.record.installedAt;
    try {
      context.registry.replace({
        ...previous,
        manifest: pkg.manifest,
        record,
        enabled: previous.enabled,
      });
    } catch (error) {
      await fsp.rm(targetDir, { recursive: true, force: true });
      throw toPluginError(error);
    }
    await fsp
      .rm(previous.record.packageDir, { recursive: true, force: true })
      .catch(() => undefined);
    const plugin = context.registry.get(pluginId);
    if (!plugin) {
      throw new PluginError('PLUGIN_NOT_FOUND', 500, '插件注册失败');
    }
    return { plugin: toPluginDescriptor(plugin), record };
  } finally {
    await fsp
      .rm(pkg.stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
};
