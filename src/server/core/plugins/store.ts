import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { OPERATOR_PRINCIPAL_ID } from '../../auth/principal';
import type {
  PluginInstallRecord,
  PluginState,
  PluginStore,
  StoredPluginEntry,
} from './types';

/** 默认归属租户标识 */
const DEFAULT_TENANT_ID = 'default';

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 创建空状态 */
export const createEmptyPluginState = (): PluginState => ({
  version: 1,
  plugins: {},
});

/** 规范化配置 */
const normalizeConfig = (value: unknown): Record<string, string | number | boolean> => {
  if (!isRecord(value)) {
    return {};
  }
  const config: Record<string, string | number | boolean> = {};
  Object.entries(value).forEach(([key, item]) => {
    if (
      typeof item === 'string' ||
      typeof item === 'number' ||
      typeof item === 'boolean'
    ) {
      config[key] = item;
    }
  });
  return config;
};

/** 规范化日志 */
const normalizeLogs = (value: unknown) => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter(
      (item): item is {
        id: number;
        time: number;
        level: 'info' | 'warn' | 'error';
        message: string;
      } =>
        isRecord(item) &&
        typeof item.id === 'number' &&
        typeof item.time === 'number' &&
        (item.level === 'info' ||
          item.level === 'warn' ||
          item.level === 'error') &&
        typeof item.message === 'string',
    )
    .map((item) => ({ ...item }));
};

/** 规范化安装记录 */
const normalizeRecord = (value: unknown): PluginInstallRecord | null => {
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
  const signatureStatus =
    value.signatureStatus === 'verified' ||
    value.signatureStatus === 'missing' ||
    value.signatureStatus === 'invalid' ||
    value.signatureStatus === 'untrusted' ||
    value.signatureStatus === 'revoked' ||
    value.signatureStatus === 'expired' ||
    value.signatureStatus === 'error'
      ? value.signatureStatus
      : 'missing';
  const grants: Record<string, 'granted' | 'denied'> = {};
  if (isRecord(value.grants)) {
    Object.entries(value.grants).forEach(([key, state]) => {
      if (state === 'granted' || state === 'denied') {
        grants[key] = state;
      }
    });
  }
  return {
    id: value.id,
    ownerId:
      typeof value.ownerId === 'string' && value.ownerId.trim()
        ? value.ownerId.trim()
        : OPERATOR_PRINCIPAL_ID,
    tenantId:
      typeof value.tenantId === 'string' && value.tenantId.trim()
        ? value.tenantId.trim()
        : DEFAULT_TENANT_ID,
    version: value.version,
    sourceType,
    sourcePath:
      typeof value.sourcePath === 'string' ? value.sourcePath : '',
    packageDir: value.packageDir,
    digest: value.digest,
    signatureStatus,
    signatureKeyId:
      typeof value.signatureKeyId === 'string'
        ? value.signatureKeyId
        : undefined,
    installedAt:
      typeof value.installedAt === 'number' ? value.installedAt : Date.now(),
    updatedAt:
      typeof value.updatedAt === 'number' ? value.updatedAt : Date.now(),
    grants,
    lastError:
      typeof value.lastError === 'string' ? value.lastError : undefined,
  };
};

/** 规范化插件条目 */
const normalizeEntry = (value: unknown): StoredPluginEntry | null => {
  if (!isRecord(value) || !isRecord(value.manifest)) {
    return null;
  }
  const record = normalizeRecord(value.record);
  const manifest = value.manifest;
  if (
    !record ||
    typeof manifest.id !== 'string' ||
    typeof manifest.version !== 'string' ||
    !Array.isArray(manifest.hooks) ||
    !Array.isArray(manifest.permissions)
  ) {
    return null;
  }
  const storage: Record<string, string> = {};
  if (isRecord(value.storage)) {
    Object.entries(value.storage).forEach(([key, item]) => {
      if (typeof item === 'string') {
        storage[key] = item;
      }
    });
  }
  return {
    manifest: manifest as unknown as StoredPluginEntry['manifest'],
    record,
    enabled: value.enabled !== false,
    config: normalizeConfig(value.config),
    storage,
    logs: normalizeLogs(value.logs),
  };
};

/**
 * 规范化持久化状态
 * @param value 原始状态
 * @returns 持久化状态
 */
export const normalizePluginState = (value: unknown): PluginState => {
  if (!isRecord(value) || !isRecord(value.plugins)) {
    return createEmptyPluginState();
  }
  const plugins: Record<string, StoredPluginEntry> = {};
  Object.entries(value.plugins).forEach(([id, item]) => {
    const entry = normalizeEntry(item);
    if (entry && entry.manifest.id === id) {
      plugins[id] = entry;
    }
  });
  return { version: 1, plugins };
};

/**
 * 创建文件状态存储
 * @param filePath 状态文件路径
 * @returns 状态存储
 */
export const createFilePluginStore = (filePath: string): PluginStore => ({
  load(): PluginState {
    try {
      return normalizePluginState(
        JSON.parse(readFileSync(filePath, 'utf8')) as unknown,
      );
    } catch {
      return createEmptyPluginState();
    }
  },
  save(state: PluginState): void {
    mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const temporary = `${filePath}.tmp`;
    writeFileSync(
      temporary,
      JSON.stringify(normalizePluginState(state)),
      { encoding: 'utf8', mode: 0o600 },
    );
    if (process.platform !== 'win32') {
      try {
        chmodSync(temporary, 0o600);
      } catch {
        // 权限收紧失败不阻断状态写入
      }
    }
    renameSync(temporary, filePath);
  },
});

/**
 * 创建内存状态存储
 * @param initial 初始状态
 * @returns 状态存储
 */
export const createMemoryPluginStore = (
  initial?: PluginState,
): PluginStore => {
  let state = initial
    ? normalizePluginState(structuredClone(initial))
    : createEmptyPluginState();
  return {
    load: () => normalizePluginState(structuredClone(state)),
    save: (next) => {
      state = normalizePluginState(structuredClone(next));
    },
  };
};
