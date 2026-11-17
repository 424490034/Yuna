import {
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { getUserDataPath } from '../../aria2/utils';
import { aria2Logger } from '../../logger';
import type { PluginConsentSnapshot, PluginGrantsMap } from '../types';
import { hostPermissionRisk } from './hostPermissions';
import type {
  DownloadPluginInstallRecord,
  DownloadPluginInstalledState,
} from './externalTypes';

/** 安装记录文件名 */
const RECORD_FILE_NAME = 'installed.json';

/** 默认归属身份标识 */
export const DEFAULT_PLUGIN_OWNER_ID = 'operator';

/** 默认归属租户标识 */
export const DEFAULT_PLUGIN_TENANT_ID = 'default';

/**
 * 归一化插件归属，缺失归属按内置操作员处理
 * @param value 归属输入
 * @returns 归属身份与租户
 */
export const normalizePluginOwner = (value?: {
  ownerId?: unknown;
  tenantId?: unknown;
}): { ownerId: string; tenantId: string } => ({
  ownerId:
    typeof value?.ownerId === 'string' && value.ownerId.trim()
      ? value.ownerId.trim()
      : DEFAULT_PLUGIN_OWNER_ID,
  tenantId:
    typeof value?.tenantId === 'string' && value.tenantId.trim()
      ? value.tenantId.trim()
      : DEFAULT_PLUGIN_TENANT_ID,
});

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 创建空状态 */
const createEmptyState = (): DownloadPluginInstalledState => ({
  version: 1,
  plugins: {},
});

/** 解析外部插件根目录 */
export const resolveExternalPluginBaseDir = (): string => {
  const override = process.env.YUNA_DOWNLOAD_PLUGIN_HOME?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.resolve(getUserDataPath(), './download-plugins');
};

/** 解析插件包目录 */
export const resolvePackageRoot = (baseDir: string): string =>
  path.join(baseDir, 'packages');

/** 解析暂存目录 */
export const resolveStagingRoot = (baseDir: string): string =>
  path.join(baseDir, '.staging');

/** 解析安装记录文件 */
export const resolveRecordFile = (baseDir: string): string =>
  path.join(baseDir, RECORD_FILE_NAME);

/** 规范化授予记录 */
const normalizeGrants = (value: unknown): PluginGrantsMap | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const grants: PluginGrantsMap = {};
  Object.entries(value).forEach(([permission, state]) => {
    if (state === 'granted' || state === 'denied') {
      grants[permission] = state;
    }
  });
  return grants;
};

/** 读取字符串数组 */
const readStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

/** 规范化信任面快照 */
const normalizeConsentSnapshot = (
  value: unknown,
): PluginConsentSnapshot | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const hostPermissions = readStringArray(value.hostPermissions);
  let risk: PluginConsentSnapshot['hostPermissionRisk'] = 'low';
  try {
    risk = hostPermissionRisk(hostPermissions);
  } catch {
    risk = 'low';
  }
  return {
    permissions: readStringArray(value.permissions),
    optionalPermissions: readStringArray(value.optionalPermissions),
    hooks: readStringArray(value.hooks),
    commands: readStringArray(value.commands),
    scriptEntry:
      typeof value.scriptEntry === 'string' ? value.scriptEntry : null,
    hostPermissions,
    hostPermissionRisk: risk,
  };
};

/** 规范化安装记录 */
const normalizeRecord = (
  value: unknown,
): DownloadPluginInstallRecord | null => {
  if (!isRecord(value)) {
    return null;
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.version !== 'string' ||
    typeof value.packageDir !== 'string' ||
    typeof value.digest !== 'string'
  ) {
    return null;
  }
  const sourceType =
    value.sourceType === 'zip'
      ? 'zip'
      : value.sourceType === 'yunaext' || value.sourceType === 'moext'
        ? 'yunaext'
        : 'directory';
  const owner = normalizePluginOwner(value);
  return {
    id: value.id,
    ownerId: owner.ownerId,
    tenantId: owner.tenantId,
    version: value.version,
    sourceType,
    sourcePath:
      typeof value.sourcePath === 'string' ? value.sourcePath : '',
    packageDir: value.packageDir,
    digest: value.digest,
    signatureStatus:
      value.signatureStatus === 'verified' ||
      value.signatureStatus === 'missing' ||
      value.signatureStatus === 'invalid' ||
      value.signatureStatus === 'untrusted' ||
      value.signatureStatus === 'revoked' ||
      value.signatureStatus === 'expired' ||
      value.signatureStatus === 'error'
        ? value.signatureStatus
        : undefined,
    signatureKeyId:
      typeof value.signatureKeyId === 'string'
        ? value.signatureKeyId
        : undefined,
    installedAt:
      typeof value.installedAt === 'number' ? value.installedAt : Date.now(),
    updatedAt:
      typeof value.updatedAt === 'number' ? value.updatedAt : Date.now(),
    grants: normalizeGrants(value.grants),
    consentSnapshot: normalizeConsentSnapshot(value.consentSnapshot),
    lastError:
      typeof value.lastError === 'string' ? value.lastError : undefined,
  };
};

/** 规范化状态 */
const normalizeState = (value: unknown): DownloadPluginInstalledState => {
  if (!isRecord(value) || !isRecord(value.plugins)) {
    return createEmptyState();
  }
  const plugins: Record<string, DownloadPluginInstallRecord> = {};
  Object.entries(value.plugins).forEach(([id, item]) => {
    const record = normalizeRecord(item);
    if (record) {
      plugins[id] = record;
    }
  });
  return { version: 1, plugins };
};

/** 外部插件安装记录存储 */
export interface ExternalPluginRecordStore {
  /** 读取状态 */
  load(): DownloadPluginInstalledState;
  /** 写入状态 */
  save(state: DownloadPluginInstalledState): void;
}

/** 创建安装记录存储 */
export const createExternalPluginRecordStore = (
  baseDir = resolveExternalPluginBaseDir(),
): ExternalPluginRecordStore => {
  const filePath = resolveRecordFile(baseDir);
  return {
    load(): DownloadPluginInstalledState {
      try {
        const raw = readFileSync(filePath, 'utf8');
        return normalizeState(JSON.parse(raw) as unknown);
      } catch {
        return createEmptyState();
      }
    },
    save(state: DownloadPluginInstalledState): void {
      try {
        mkdirSync(path.dirname(filePath), { recursive: true });
        const temporaryPath = `${filePath}.tmp`;
        writeFileSync(
          temporaryPath,
          JSON.stringify(normalizeState(state)),
          'utf8',
        );
        renameSync(temporaryPath, filePath);
      } catch (error) {
        aria2Logger.warn(
          '[Yuna-Aria2] persist external plugin records failed:',
          (error as Error).message,
        );
        throw error;
      }
    },
  };
};
