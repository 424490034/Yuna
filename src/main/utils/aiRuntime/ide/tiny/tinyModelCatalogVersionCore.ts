/**
 * Tiny 模型目录版本核心：宽松语义版本比较与运行时兼容区间判断。
 */

import type { TinyModelCatalogEntry } from './tinyModelCatalogTypes';

/** 版本解析结果 */
interface ParsedTinyModelVersion {
  /** 数字段 */
  numbers: number[];
  /** 预发布标识 */
  prerelease: string;
}

/**
 * 解析版本字符串的数字段与预发布标识。
 * @param value 版本字符串
 * @returns 解析结果
 */
function parseTinyModelVersion(value: string): ParsedTinyModelVersion {
  /** 去除构建元数据后的版本 */
  const withoutBuild = value.trim().split('+')[0];
  /** 首个预发布分隔位置 */
  const prereleaseIndex = withoutBuild.indexOf('-');
  /** 数字部分 */
  const numericPart = prereleaseIndex >= 0 ? withoutBuild.slice(0, prereleaseIndex) : withoutBuild;
  /** 预发布部分 */
  const prerelease = prereleaseIndex >= 0 ? withoutBuild.slice(prereleaseIndex + 1) : '';
  /** 数字段 */
  const numbers = numericPart.split('.').map((segment) => {
    /** 解析后的数字 */
    const parsed = Number.parseInt(segment, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  return { numbers, prerelease };
}

/**
 * 比较两个预发布标识（遵循空标识更高的常见语义）。
 * @param left 左侧标识
 * @param right 右侧标识
 * @returns 比较结果
 */
function comparePrerelease(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  if (left.length === 0) {
    return 1;
  }
  if (right.length === 0) {
    return -1;
  }
  /** 左侧标识片段 */
  const leftParts = left.split('.');
  /** 右侧标识片段 */
  const rightParts = right.split('.');
  /** 较短片段长度 */
  const length = Math.min(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    /** 左侧数字 */
    const leftNumber = Number.parseInt(leftParts[index], 10);
    /** 右侧数字 */
    const rightNumber = Number.parseInt(rightParts[index], 10);
    /** 左侧是否为数字 */
    const leftIsNumber = Number.isFinite(leftNumber) && /^\d+$/.test(leftParts[index]);
    /** 右侧是否为数字 */
    const rightIsNumber = Number.isFinite(rightNumber) && /^\d+$/.test(rightParts[index]);
    if (leftIsNumber && rightIsNumber && leftNumber !== rightNumber) {
      return leftNumber < rightNumber ? -1 : 1;
    }
    if (leftIsNumber !== rightIsNumber) {
      return leftIsNumber ? -1 : 1;
    }
    if (!leftIsNumber && leftParts[index] !== rightParts[index]) {
      return leftParts[index] < rightParts[index] ? -1 : 1;
    }
  }
  return leftParts.length === rightParts.length ? 0 : leftParts.length < rightParts.length ? -1 : 1;
}

/**
 * 比较两个模型版本。
 * @param left 左侧版本
 * @param right 右侧版本
 * @returns 左侧小于右侧为负，相等为零，大于为正
 */
export function compareTinyModelVersions(left: string, right: string): number {
  /** 左侧解析结果 */
  const leftVersion = parseTinyModelVersion(left);
  /** 右侧解析结果 */
  const rightVersion = parseTinyModelVersion(right);
  /** 数字段最大长度 */
  const length = Math.max(leftVersion.numbers.length, rightVersion.numbers.length);
  for (let index = 0; index < length; index += 1) {
    /** 左侧数字段 */
    const leftNumber = leftVersion.numbers[index] ?? 0;
    /** 右侧数字段 */
    const rightNumber = rightVersion.numbers[index] ?? 0;
    if (leftNumber !== rightNumber) {
      return leftNumber < rightNumber ? -1 : 1;
    }
  }
  return comparePrerelease(leftVersion.prerelease, rightVersion.prerelease);
}

/**
 * 判断目录条目是否兼容指定运行时版本。
 * @param entry 目录条目
 * @param runtimeVersion 运行时版本（缺省视为不限制）
 * @returns 是否兼容
 */
export function isTinyModelCatalogEntryCompatible(
  entry: TinyModelCatalogEntry,
  runtimeVersion?: string,
): boolean {
  if (!runtimeVersion) {
    return true;
  }
  if (entry.minRuntimeVersion && compareTinyModelVersions(runtimeVersion, entry.minRuntimeVersion) < 0) {
    return false;
  }
  if (entry.maxRuntimeVersion && compareTinyModelVersions(runtimeVersion, entry.maxRuntimeVersion) > 0) {
    return false;
  }
  return true;
}
