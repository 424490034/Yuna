import {
  buildConsentSnapshot,
  diffConsentSnapshots,
  mergeGrants,
  requiresPermissionConfirmation,
} from '../../../main/utils/downloadPlugins/permissions';
import type {
  PluginConsentPreview,
  PluginGrantsMap,
} from '../../../main/utils/downloadPlugins/types';
import { PluginError } from './errors';
import type { PluginLifecycleContext } from './lifecycleContext';
import { readHeadlessPluginPackage } from './package';
import type {
  HeadlessPluginManifest,
  PluginInstallOptions,
  PluginInstallRecord,
} from './types';

/**
 * 构造权限确认预览
 * @param manifest 新清单
 * @param previous 旧清单
 * @param previousGrants 旧授予记录
 * @param patch 授予补丁
 * @returns 权限确认预览
 */
export const buildConsent = (
  manifest: HeadlessPluginManifest,
  previous: HeadlessPluginManifest | null,
  previousGrants: PluginGrantsMap | undefined,
  patch: PluginGrantsMap | undefined,
): PluginConsentPreview => {
  const diff = diffConsentSnapshots(
    previous ? buildConsentSnapshot(previous) : null,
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
    grants: mergeGrants(manifest, previousGrants, patch),
    requiresConfirmation: requiresPermissionConfirmation(diff),
  };
};

/**
 * 构造权限确认预览并映射校验异常
 * @param manifest 新清单
 * @param previous 旧清单
 * @param previousGrants 旧授予记录
 * @param patch 授予补丁
 * @returns 权限确认预览
 */
export const safeBuildConsent = (
  manifest: HeadlessPluginManifest,
  previous: HeadlessPluginManifest | null,
  previousGrants: PluginGrantsMap | undefined,
  patch: PluginGrantsMap | undefined,
): PluginConsentPreview => {
  try {
    return buildConsent(manifest, previous, previousGrants, patch);
  } catch (error) {
    throw new PluginError(
      'PLUGIN_INVALID_MANIFEST',
      400,
      error instanceof Error ? error.message : String(error),
    );
  }
};

/**
 * 构造安装记录
 * @param manifest 插件清单
 * @param source 包信息
 * @param grants 授予记录
 * @param timestamp 时间戳
 * @returns 安装记录
 */
export const buildRecord = (
  manifest: HeadlessPluginManifest,
  source: {
    sourceType: PluginInstallRecord['sourceType'];
    sourcePath: string;
    packageDir: string;
    digest: string;
    signatureStatus: PluginInstallRecord['signatureStatus'];
    signatureKeyId?: string;
  },
  grants: PluginGrantsMap,
  timestamp: number,
): PluginInstallRecord => ({
  id: manifest.id,
  version: manifest.version,
  sourceType: source.sourceType,
  sourcePath: source.sourcePath,
  packageDir: source.packageDir,
  digest: source.digest,
  signatureStatus: source.signatureStatus,
  signatureKeyId: source.signatureKeyId,
  installedAt: timestamp,
  updatedAt: timestamp,
  grants,
});

/**
 * 确认权限
 * @param preview 权限预览
 * @param options 安装选项
 */
export const assertConsent = (
  preview: PluginConsentPreview,
  options: PluginInstallOptions,
): void => {
  if (
    options.requireConsent &&
    preview.requiresConfirmation &&
    !options.confirm
  ) {
    throw new PluginError(
      'PLUGIN_CONSENT_REQUIRED',
      409,
      '插件新增权限需要二次确认',
      preview,
    );
  }
};

/** 读取安装包 */
export const readPackage = (
  context: PluginLifecycleContext,
  sourcePath: string,
) =>
  readHeadlessPluginPackage({
    sourcePath,
    stagingRoot: context.paths.stagingRoot,
    signature: {
      required: !context.allowUnsigned,
      trustedKeys: context.trustRoot.keys,
    },
  });
