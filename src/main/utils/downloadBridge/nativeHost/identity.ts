import fs from 'node:fs';
import path from 'node:path';
import { resolveNativeHostResourceDirectory, type NativeHostPathOptions } from './paths';
import type { NativeHostExtensionIdentity } from './types';

/** 打包扩展标识文件名 */
const EXTENSION_IDENTITY_FILENAME = 'extension-id.json';

/**
 * 解析打包扩展标识文件路径
 * @param options 路径配置
 * @returns 标识文件绝对路径
 */
export const resolvePackagedExtensionIdentityPath = (
  options: NativeHostPathOptions = {},
): string => {
  const resourcesRoot = path.dirname(resolveNativeHostResourceDirectory(options));
  return path.join(resourcesRoot, 'download-extension', EXTENSION_IDENTITY_FILENAME);
};

/**
 * 校验扩展标识对象
 * @param value 原始解析结果
 * @returns 合法标识或 null
 */
const normalizeIdentity = (value: unknown): NativeHostExtensionIdentity | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const chrome = record.chrome;
  const edge = record.edge;
  const firefox = record.firefox;
  if (
    typeof chrome !== 'string' ||
    typeof edge !== 'string' ||
    typeof firefox !== 'string' ||
    !chrome ||
    !edge ||
    !firefox ||
    chrome !== edge
  ) {
    return null;
  }
  return { chrome, edge, firefox };
};

/**
 * 读取打包固定的扩展标识
 * @param options 路径配置
 * @returns 固定标识，缺失或格式错误时为 null
 */
export const readPackagedExtensionIdentity = (
  options: NativeHostPathOptions = {},
): NativeHostExtensionIdentity | null => {
  const filePath = resolvePackagedExtensionIdentityPath(options);
  try {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    return normalizeIdentity(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch {
    return null;
  }
};
