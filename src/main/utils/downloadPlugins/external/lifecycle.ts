import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import type { DownloadPluginRegistry } from '../registryTypes';
import type { DownloadPluginNotifyEvent } from '../types';
import { buildExternalPluginDefinition } from './definition';
import type {
  DownloadPluginInstallRecord,
  DownloadPluginInstallResult,
  DownloadPluginInstalledState,
} from './externalTypes';
import { readPluginPackage } from './packageReader';
import {
  assertRecordDir,
  pathExists,
  resolveTargetDir,
} from './paths';
import type { ExternalPluginRecordStore } from './recordStore';
import type { TrustedPluginKey } from './signature';

/** 外部插件生命周期上下文 */
export interface ExternalPluginLifecycleContext {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 安装记录存储 */
  store: ExternalPluginRecordStore;
  /** 插件包根目录 */
  packageRoot: string;
  /** 暂存根目录 */
  stagingRoot: string;
  /** 时间源 */
  now: () => number;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 是否允许未签名插件 */
  allowUnsigned?: boolean;
  /** 可信公钥 */
  trustedKeys?: TrustedPluginKey[];
}

/** 安装外部插件 */
export const installExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  sourcePath: string,
): Promise<DownloadPluginInstallResult> => {
  const { registry, store, stagingRoot, now, notify } = context;
  const pkg = await readPluginPackage({
    sourcePath,
    stagingRoot,
    signature: {
      required: !context.allowUnsigned,
      trustedKeys: context.trustedKeys ?? [],
    },
  });
  try {
    const { manifest } = pkg;
    if (registry.has(manifest.id)) {
      throw new Error(`插件已安装：${manifest.id}`);
    }
    const state = store.load();
    if (state.plugins[manifest.id]) {
      throw new Error(`插件已安装：${manifest.id}`);
    }
    const targetDir = resolveTargetDir(
      context.packageRoot,
      manifest.id,
      manifest.version,
    );
    if (await pathExists(targetDir)) {
      throw new Error(
        `插件版本目录已存在：${manifest.id}@${manifest.version}`,
      );
    }
    await fsp.mkdir(path.dirname(targetDir), { recursive: true });
    await fsp.rename(pkg.stagingDir, targetDir);

    const timestamp = now();
    const record: DownloadPluginInstallRecord = {
      id: manifest.id,
      version: manifest.version,
      sourceType: pkg.sourceType,
      sourcePath: pkg.sourcePath,
      packageDir: targetDir,
      digest: pkg.digest,
      signatureStatus: pkg.signatureStatus,
      signatureKeyId: pkg.signatureKeyId,
      installedAt: timestamp,
      updatedAt: timestamp,
    };
    const nextState: DownloadPluginInstalledState = {
      version: 1,
      plugins: { ...state.plugins, [manifest.id]: record },
    };
    try {
      store.save(nextState);
      registry.register(
        buildExternalPluginDefinition(manifest, {
          registry,
          packageDir: targetDir,
          now,
          notify,
        }),
      );
    } catch (error) {
      await fsp.rm(targetDir, { recursive: true, force: true });
      store.save(state);
      throw error;
    }
    const plugin = registry.get(manifest.id);
    if (!plugin) {
      throw new Error(`插件注册失败：${manifest.id}`);
    }
    return { plugin, record };
  } finally {
    await fsp
      .rm(pkg.stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
};

/** 更新外部插件 */
export const updateExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  id: string,
  sourcePath: string,
): Promise<DownloadPluginInstallResult> => {
  const { registry, store, stagingRoot, now, notify } = context;
  const state = store.load();
  const previous = state.plugins[id];
  if (!previous) {
    throw new Error(`插件未安装：${id}`);
  }
  assertRecordDir(context.packageRoot, previous);
  if (registry.getManifest(id)?.builtin) {
    throw new Error(`内置插件不能更新：${id}`);
  }
  const pkg = await readPluginPackage({
    sourcePath,
    stagingRoot,
    signature: {
      required: !context.allowUnsigned,
      trustedKeys: context.trustedKeys ?? [],
    },
  });
  try {
    if (pkg.manifest.id !== id) {
      throw new Error(`更新包标识不匹配：${pkg.manifest.id} ≠ ${id}`);
    }
    if (!semver.gt(pkg.manifest.version, previous.version)) {
      throw new Error(
        `更新版本必须高于已安装版本：${pkg.manifest.version} ≤ ${previous.version}`,
      );
    }
    const targetDir = resolveTargetDir(
      context.packageRoot,
      id,
      pkg.manifest.version,
    );
    if (await pathExists(targetDir)) {
      throw new Error(`插件版本目录已存在：${id}@${pkg.manifest.version}`);
    }
    await fsp.mkdir(path.dirname(targetDir), { recursive: true });
    await fsp.rename(pkg.stagingDir, targetDir);

    const record: DownloadPluginInstallRecord = {
      ...previous,
      version: pkg.manifest.version,
      sourceType: pkg.sourceType,
      sourcePath: pkg.sourcePath,
      packageDir: targetDir,
      digest: pkg.digest,
      signatureStatus: pkg.signatureStatus,
      signatureKeyId: pkg.signatureKeyId,
      updatedAt: now(),
      lastError: undefined,
    };
    const nextState: DownloadPluginInstalledState = {
      version: 1,
      plugins: { ...state.plugins, [id]: record },
    };
    const previousDefinition = registry.getDefinition(id);
    try {
      store.save(nextState);
      registry.unregister(id);
      registry.register(
        buildExternalPluginDefinition(pkg.manifest, {
          registry,
          packageDir: targetDir,
          now,
          notify,
        }),
      );
    } catch (error) {
      await fsp.rm(targetDir, { recursive: true, force: true });
      store.save(state);
      if (previousDefinition && !registry.has(id)) {
        registry.register(previousDefinition);
      }
      throw error;
    }
    await fsp
      .rm(previous.packageDir, { recursive: true, force: true })
      .catch(() => undefined);
    const plugin = registry.get(id);
    if (!plugin) {
      throw new Error(`插件注册失败：${id}`);
    }
    return { plugin, record };
  } finally {
    await fsp
      .rm(pkg.stagingDir, { recursive: true, force: true })
      .catch(() => undefined);
  }
};

/** 卸载外部插件 */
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
  void fsp
    .rm(record.packageDir, { recursive: true, force: true })
    .catch(() => undefined);
};
