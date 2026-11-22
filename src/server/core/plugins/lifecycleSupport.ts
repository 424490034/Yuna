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
import { OPERATOR_PRINCIPAL_ID } from '../../auth/principal';
import { PluginError } from './errors';
import type { PluginLifecycleContext } from './lifecycleContext';
import { readHeadlessPluginPackage } from './package';
import type {
  HeadlessPluginManifest,
  PluginInstallOptions,
  PluginInstallOwner,
  PluginInstallRecord,
} from './types';

/** 默认归属租户标识 */
const DEFAULT_TENANT_ID = 'default';

/**
 * 归一化安装归属，缺失归属按内置操作员处理
 * @param owner 归属输入
 * @returns 归属身份与租户
 */
export const resolvePluginOwner = (owner?: {
  id?: string;
  tenantId?: string;
}): PluginInstallOwner => ({
  id: owner?.id?.trim() || OPERATOR_PRINCIPAL_ID,
  tenantId: owner?.tenantId?.trim() || DEFAULT_TENANT_ID,
});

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
 * @param input 记录输入
 * @returns 安装记录
 */
export const buildRecord = (input: {
  /** 插件清单 */
  manifest: HeadlessPluginManifest;
  /** 包信息 */
  source: {
    /** 来源类型 */
    sourceType: PluginInstallRecord['sourceType'];
    /** 原始来源路径 */
    sourcePath: string;
    /** 安装目录 */
    packageDir: string;
    /** 包摘要 */
    digest: string;
    /** 签名状态 */
    signatureStatus: PluginInstallRecord['signatureStatus'];
    /** 签名密钥标识 */
    signatureKeyId?: string;
  };
  /** 授予记录 */
  grants: PluginGrantsMap;
  /** 时间戳 */
  timestamp: number;
  /** 安装归属 */
  owner?: {
    /** 归属身份标识 */
    id?: string;
    /** 归属租户标识 */
    tenantId?: string;
  };
}): PluginInstallRecord => {
  const owner = resolvePluginOwner(input.owner);
  return {
    id: input.manifest.id,
    version: input.manifest.version,
    sourceType: input.source.sourceType,
    sourcePath: input.source.sourcePath,
    packageDir: input.source.packageDir,
    digest: input.source.digest,
    signatureStatus: input.source.signatureStatus,
    signatureKeyId: input.source.signatureKeyId,
    ownerId: owner.id,
    tenantId: owner.tenantId,
    installedAt: input.timestamp,
    updatedAt: input.timestamp,
    grants: input.grants,
  };
};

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
