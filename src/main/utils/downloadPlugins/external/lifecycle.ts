import { rmSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import type { DownloadPluginRegistry } from '../registryTypes';
import type {
  DownloadPluginManifest,
  DownloadPluginNotifyEvent,
  PluginConsentPreview,
  PluginConsentSnapshot,
  PluginGrantsMap,
} from '../types';
import {
  buildConsentSnapshot,
  diffConsentSnapshots,
  effectivePermissions,
  mergeGrants,
  requiresPermissionConfirmation,
} from '../permissions';
import { buildExternalPluginDefinition } from './definition';
import type {
  DownloadPluginInstallOptions,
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
  /** 外部插件根目录 */
  baseDir?: string;
  /** 插件数据总目录 */
  dataRoot?: string;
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

/** 权限确认异常 */
export class PluginConsentRequiredError extends Error {
  /** 待确认预览 */
  readonly preview: PluginConsentPreview;

  constructor(preview: PluginConsentPreview) {
    super('插件新增权限需要二次确认');
    this.name = 'PluginConsentRequiredError';
    this.preview = preview;
  }
}

/** 构造确认预览 */
const buildPreview = ({
  manifest,
  previousSnapshot,
  previousGrants,
  grantsPatch,
}: {
  manifest: DownloadPluginManifest;
  previousSnapshot: PluginConsentSnapshot | null;
  previousGrants: PluginGrantsMap | undefined;
  grantsPatch: PluginGrantsMap | undefined;
}): PluginConsentPreview => {
  const diff = diffConsentSnapshots(
    previousSnapshot,
    buildConsentSnapshot(manifest),
  );
  return {
    manifest: {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      author: manifest.author,
    },
    diff,
    grants: mergeGrants(manifest, previousGrants, grantsPatch),
    requiresConfirmation: requiresPermissionConfirmation(diff),
  };
};

/** 解析旧信任面快照 */
const resolvePreviousSnapshot = (
  registry: DownloadPluginRegistry,
  record: DownloadPluginInstallRecord | undefined,
): PluginConsentSnapshot | null => {
  if (record?.consentSnapshot) {
    return record.consentSnapshot;
  }
  const manifest = record ? registry.getManifest(record.id) : undefined;
  return manifest ? buildConsentSnapshot(manifest) : null;
};

/** 读取插件包并保证清理暂存目录 */
const readPackageForInspection = async (
  context: ExternalPluginLifecycleContext,
  sourcePath: string,
) => {
  const pkg = await readPluginPackage({
    sourcePath,
    stagingRoot: context.stagingRoot,
    signature: {
      required: !context.allowUnsigned,
      trustedKeys: context.trustedKeys ?? [],
    },
  });
  await fsp
    .rm(pkg.stagingDir, { recursive: true, force: true })
    .catch(() => undefined);
  return pkg;
};

/** 预检安装权限差异 */
export const inspectInstallExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  sourcePath: string,
  grants?: PluginGrantsMap,
): Promise<PluginConsentPreview> => {
  const pkg = await readPackageForInspection(context, sourcePath);
  return buildPreview({
    manifest: pkg.manifest,
    previousSnapshot: null,
    previousGrants: undefined,
    grantsPatch: grants,
  });
};

/** 预检更新权限差异 */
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
  return buildPreview({
    manifest: pkg.manifest,
    previousSnapshot: resolvePreviousSnapshot(context.registry, previous),
    previousGrants: previous.grants,
    grantsPatch: grants,
  });
};

/** 安装外部插件 */
export const installExternalPlugin = async (
  context: ExternalPluginLifecycleContext,
  sourcePath: string,
  options: DownloadPluginInstallOptions = {},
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
    const preview = buildPreview({
      manifest,
      previousSnapshot: null,
      previousGrants: undefined,
      grantsPatch: options.grants,
    });
    if (
      options.requireConsent &&
      preview.requiresConfirmation &&
      !options.confirm
    ) {
      throw new PluginConsentRequiredError(preview);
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
      grants: preview.grants,
      consentSnapshot: buildConsentSnapshot(manifest),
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
          baseDir: context.baseDir,
          now,
          notify,
          resolvePermissions: (target) =>
            effectivePermissions(
              target,
              store.load().plugins[manifest.id]?.grants,
            ),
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
  input: {
    id: string;
    sourcePath: string;
    options?: DownloadPluginInstallOptions;
  },
): Promise<DownloadPluginInstallResult> => {
  const { id, sourcePath, options = {} } = input;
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
    const preview = buildPreview({
      manifest: pkg.manifest,
      previousSnapshot: resolvePreviousSnapshot(registry, previous),
      previousGrants: previous.grants,
      grantsPatch: options.grants,
    });
    if (
      options.requireConsent &&
      preview.requiresConfirmation &&
      !options.confirm
    ) {
      throw new PluginConsentRequiredError(preview);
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
      grants: preview.grants,
      consentSnapshot: buildConsentSnapshot(pkg.manifest),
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
          baseDir: context.baseDir,
          now,
          notify,
          resolvePermissions: (target) =>
            effectivePermissions(target, store.load().plugins[id]?.grants),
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
