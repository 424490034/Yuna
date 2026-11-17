import { readFileSync } from 'node:fs';
import path from 'node:path';
import semver from 'semver';
import type { HeadlessPluginManifest } from './types';

/** 宿主版本兜底值 */
export const FALLBACK_HOST_VERSION = '0.0.0';

/** 版本号分段 */
type VersionParts = [number, number, number];

/**
 * 解析版本号
 * @param value 版本文本
 * @returns 版本分段或 null
 */
export const parseVersion = (value: string): VersionParts | null => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(value.trim());
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

/**
 * 比较版本号
 * @param left 左侧版本
 * @param right 右侧版本
 * @returns 比较结果
 */
export const compareVersions = (left: string, right: string): number => {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) {
    return 0;
  }
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) {
      return a[index] < b[index] ? -1 : 1;
    }
  }
  return 0;
};

/**
 * 判断版本是否满足比较符
 * @param version 当前版本
 * @param operator 比较符
 * @param target 目标版本
 * @returns 是否满足
 */
const compareWithOperator = (
  version: VersionParts,
  operator: string,
  target: VersionParts,
): boolean => {
  const result =
    version[0] === target[0]
      ? version[1] === target[1]
        ? version[2] === target[2]
          ? 0
          : version[2] < target[2]
            ? -1
            : 1
        : version[1] < target[1]
          ? -1
          : 1
      : version[0] < target[0]
        ? -1
        : 1;
  if (operator === '>=') {
    return result >= 0;
  }
  if (operator === '>') {
    return result > 0;
  }
  if (operator === '<=') {
    return result <= 0;
  }
  if (operator === '<') {
    return result < 0;
  }
  return result === 0;
};

/**
 * 判断版本是否满足单个约束
 * @param version 当前版本
 * @param token 约束文本
 * @returns 是否满足
 */
const satisfiesToken = (version: VersionParts, token: string): boolean => {
  if (!token || token === '*' || token === 'x' || token === 'X') {
    return true;
  }
  const match = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token);
  if (!match) {
    return false;
  }
  const operator = match[1] ?? '';
  const target = parseVersion(match[2]);
  if (!target) {
    return false;
  }
  if (operator === '^') {
    if (!compareWithOperator(version, '>=', target)) {
      return false;
    }
    const upper: VersionParts =
      target[0] > 0
        ? [target[0] + 1, 0, 0]
        : target[1] > 0
          ? [0, target[1] + 1, 0]
          : [0, 0, target[2] + 1];
    return compareWithOperator(version, '<', upper);
  }
  if (operator === '~') {
    if (!compareWithOperator(version, '>=', target)) {
      return false;
    }
    return compareWithOperator(version, '<', [target[0], target[1] + 1, 0]);
  }
  return compareWithOperator(version, operator || '=', target);
};

/**
 * 判断版本是否满足 semver 范围
 * 支持 ||、空格分隔的比较符、^、~、*，其余表达式失败关闭
 * @param version 当前版本
 * @param range 范围
 * @returns 是否满足
 */
export const satisfiesVersionRange = (
  version: string,
  range: string,
): boolean => {
  if (semver.valid(version) && semver.validRange(range)) {
    return semver.satisfies(version, range, { includePrerelease: true });
  }
  const parsed = parseVersion(version);
  if (!parsed) {
    return false;
  }
  const alternatives = range
    .split('||')
    .map((item) => item.trim())
    .filter(Boolean);
  if (alternatives.length === 0) {
    return false;
  }
  return alternatives.some((alternative) =>
    alternative
      .split(/\s+/)
      .filter(Boolean)
      .every((token) => satisfiesToken(parsed, token)),
  );
};

/**
 * 从候选路径读取 package.json 版本
 * @returns 版本号
 */
const readPackageVersion = (): string => {
  const candidates = [
    path.resolve(process.cwd(), 'package.json'),
    path.resolve(__dirname, '../../../../package.json'),
    path.resolve(__dirname, '../../../package.json'),
  ];
  for (const candidate of candidates) {
    try {
      const raw = JSON.parse(readFileSync(candidate, 'utf8')) as unknown;
      if (
        typeof raw === 'object' &&
        raw !== null &&
        typeof (raw as Record<string, unknown>).version === 'string'
      ) {
        const version = (raw as Record<string, string>).version;
        if (parseVersion(version)) {
          return version;
        }
      }
    } catch {
      continue;
    }
  }
  return FALLBACK_HOST_VERSION;
};

/** 已解析宿主版本 */
let cachedHostVersion: string | null = null;

/**
 * 读取宿主版本
 * @returns 宿主版本
 */
export const resolveHeadlessHostVersion = (): string => {
  if (cachedHostVersion === null) {
    cachedHostVersion = readPackageVersion();
  }
  return cachedHostVersion;
};

/**
 * 检查插件引擎范围与宿主版本是否兼容
 * @param manifest 插件清单
 * @param hostVersion 宿主版本
 * @returns 兼容性结果
 */
export const checkHeadlessEngineCompatibility = (
  manifest: Pick<HeadlessPluginManifest, 'engines'>,
  hostVersion = resolveHeadlessHostVersion(),
): { compatible: true } | { compatible: false; error: string } => {
  const range = manifest.engines?.yuna;
  if (!range) {
    return { compatible: true };
  }
  if (!parseVersion(hostVersion)) {
    return {
      compatible: false,
      error: `宿主版本不合法，无法校验插件兼容性：${hostVersion}`,
    };
  }
  if (!satisfiesVersionRange(hostVersion, range)) {
    return {
      compatible: false,
      error: `插件不兼容当前宿主版本：要求 yuna ${range}，当前 ${hostVersion}`,
    };
  }
  return { compatible: true };
};

/**
 * 断言插件引擎范围与宿主版本兼容
 * @param manifest 插件清单
 * @param hostVersion 宿主版本
 */
export const assertHeadlessEngineCompatibility = (
  manifest: Pick<HeadlessPluginManifest, 'engines'>,
  hostVersion = resolveHeadlessHostVersion(),
): void => {
  const result = checkHeadlessEngineCompatibility(manifest, hostVersion);
  if (!result.compatible) {
    throw new Error(result.error);
  }
};
