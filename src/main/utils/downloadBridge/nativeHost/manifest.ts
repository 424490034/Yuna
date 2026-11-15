import fs from 'node:fs';
import { NATIVE_HOST_NAME } from '../constants';
import { isValidExtensionId } from '../security';
import { NATIVE_HOST_BROWSERS, NATIVE_HOST_DESCRIPTION } from './constants';
import { resolveNativeHostTemplatePath } from './paths';
import type {
  NativeHostBrowser,
  NativeHostExtensionIds,
  NativeHostManifest,
} from './types';

/** 清单生成参数 */
export interface NativeHostManifestInput {
  /** 浏览器类型 */
  browser: NativeHostBrowser;
  /** 启动器绝对路径 */
  launcherPath: string;
  /** 扩展标识列表 */
  extensionIds: string[];
}

/** 清单模板占位符 */
const TOKENS = {
  description: '__DESCRIPTION__',
  path: '__HOST_PATH__',
  origins: '__ALLOWED_ORIGINS__',
  extensions: '__ALLOWED_EXTENSIONS__',
} as const;

/**
 * 映射校验用的浏览器类型
 * @param browser 浏览器类型
 * @returns 校验类型
 */
const toBridgeBrowser = (browser: NativeHostBrowser) =>
  browser === 'chrome' ? 'chromium' : browser;

/**
 * 校验扩展标识并去重
 * @param browser 浏览器类型
 * @param extensionIds 扩展标识列表
 * @returns 合法扩展标识
 */
export const normalizeExtensionIds = (
  browser: NativeHostBrowser,
  extensionIds: string[],
): string[] => {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of extensionIds) {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value || seen.has(value)) {
      continue;
    }
    if (!isValidExtensionId(toBridgeBrowser(browser), value)) {
      throw new Error(`扩展标识格式不合法: ${value}`);
    }
    seen.add(value);
    result.push(value);
  }
  return result;
};

/**
 * 规范化扩展标识输入
 * @param input 扩展标识
 * @returns 规范化结果
 */
export const normalizeNativeHostIds = (
  input: Partial<NativeHostExtensionIds> | undefined,
): NativeHostExtensionIds => {
  const result: NativeHostExtensionIds = { chrome: [], edge: [], firefox: [] };
  for (const browser of NATIVE_HOST_BROWSERS) {
    result[browser] = normalizeExtensionIds(browser, input?.[browser] ?? []);
  }
  return result;
};

/**
 * 构建允许的扩展来源
 * @param extensionIds Chromium 扩展标识
 * @returns 来源列表
 */
export const buildAllowedOrigins = (extensionIds: string[]): string[] =>
  extensionIds.map((id) => `chrome-extension://${id}/`);

/**
 * 渲染清单模板
 * @param template 模板内容
 * @param input 清单参数
 * @returns 清单对象
 */
export const renderNativeHostManifest = (
  template: string,
  input: NativeHostManifestInput,
): NativeHostManifest => {
  const extensionIds = normalizeExtensionIds(input.browser, input.extensionIds);
  if (extensionIds.length === 0) {
    throw new Error('至少需要一个扩展标识');
  }
  const rendered = template
    .replaceAll(TOKENS.description, JSON.stringify(NATIVE_HOST_DESCRIPTION).slice(1, -1))
    .replaceAll(TOKENS.path, JSON.stringify(input.launcherPath).slice(1, -1))
    .replaceAll(TOKENS.origins, JSON.stringify(buildAllowedOrigins(extensionIds)))
    .replaceAll(TOKENS.extensions, JSON.stringify(extensionIds));
  const parsed: unknown = JSON.parse(rendered);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('清单模板格式不合法');
  }
  return parsed as NativeHostManifest;
};

/**
 * 读取并渲染浏览器清单
 * @param input 清单参数
 * @param templatePath 模板路径
 * @returns 清单对象
 */
export const buildNativeHostManifest = (
  input: NativeHostManifestInput,
  templatePath = resolveNativeHostTemplatePath(input.browser),
): NativeHostManifest => {
  const template = fs.readFileSync(templatePath, 'utf8');
  return renderNativeHostManifest(template, input);
};

/**
 * 从清单读取扩展标识
 * @param browser 浏览器类型
 * @param manifest 清单对象
 * @returns 扩展标识
 */
export const readManifestExtensionIds = (
  browser: NativeHostBrowser,
  manifest: NativeHostManifest,
): string[] => {
  if (browser === 'firefox') {
    return (manifest.allowed_extensions ?? []).filter(
      (item): item is string => typeof item === 'string',
    );
  }
  return (manifest.allowed_origins ?? [])
    .map((origin) => /^chrome-extension:\/\/([a-p]{32})\/$/.exec(origin)?.[1])
    .filter((item): item is string => Boolean(item));
};

/**
 * 校验清单主机名
 * @param manifest 清单对象
 * @returns 是否匹配
 */
export const isExpectedManifest = (manifest: NativeHostManifest): boolean =>
  manifest.name === NATIVE_HOST_NAME && manifest.type === 'stdio';
