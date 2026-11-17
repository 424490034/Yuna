import fsp from 'node:fs/promises';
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
  mergeGrants,
  requiresPermissionConfirmation,
} from '../permissions';
import type { DownloadPluginInstallRecord } from './externalTypes';
import { readPluginPackage } from './packageReader';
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

/**
 * 构造确认预览
 * @param input 预览参数
 * @returns 权限确认预览
 */
export const buildPreview = ({
  manifest,
  previousSnapshot,
  previousGrants,
  grantsPatch,
}: {
  /** 插件清单 */
  manifest: DownloadPluginManifest;
  /** 旧信任面快照 */
  previousSnapshot: PluginConsentSnapshot | null;
  /** 旧授予记录 */
  previousGrants: PluginGrantsMap | undefined;
  /** 授予补丁 */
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

/**
 * 解析旧信任面快照
 * @param registry 插件注册表
 * @param record 安装记录
 * @returns 旧信任面快照
 */
export const resolvePreviousSnapshot = (
  registry: DownloadPluginRegistry,
  record: DownloadPluginInstallRecord | undefined,
): PluginConsentSnapshot | null => {
  if (record?.consentSnapshot) {
    return record.consentSnapshot;
  }
  const manifest = record ? registry.getManifest(record.id) : undefined;
  return manifest ? buildConsentSnapshot(manifest) : null;
};

/**
 * 读取插件包并保证清理暂存目录
 * @param context 生命周期上下文
 * @param sourcePath 来源路径
 * @returns 解包结果
 */
export const readPackageForInspection = async (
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

/**
 * 记录未签名兼容开关审计日志
 * @param context 生命周期上下文
 * @param signatureStatus 签名状态
 * @param pluginId 插件标识
 * @param action 操作描述
 */
export const warnUnsignedPlugin = (
  context: ExternalPluginLifecycleContext,
  signatureStatus: string,
  pluginId: string,
  action: string,
): void => {
  if (signatureStatus === 'missing' && context.allowUnsigned) {
    context.registry.appendLog(
      pluginId,
      'warn',
      `插件未签名，已按显式 allowUnsigned 兼容开关${action}`,
    );
  }
};
