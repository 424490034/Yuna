/**
 * Tiny 缓存路径核心：缓存根解析、路径段校验与目录逃逸防护。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  MAX_SEGMENT_LENGTH,
  TINY_MODEL_CACHE_ENV,
  TinyModelCacheError,
  type TinyModelCacheRootOptions,
  type TinyModelVersionOptions,
} from './tinyModelCacheTypes';

/**
 * 解析缓存根目录。
 * @param options 解析选项
 * @returns 缓存根绝对路径
 */
export function resolveTinyModelCacheRoot(options: TinyModelCacheRootOptions = {}): string {
  // info 显式缓存根优先
  if (options.cacheRoot && options.cacheRoot.trim().length > 0) {
    return path.resolve(options.cacheRoot);
  }
  /** 环境变量来源 */
  const env = options.env ?? process.env;
  /** 环境变量缓存根 */
  const envRoot = env[TINY_MODEL_CACHE_ENV];
  if (typeof envRoot === 'string' && envRoot.trim().length > 0) {
    return path.resolve(envRoot);
  }
  /** 用户主目录 */
  const homeDir = options.homeDir && options.homeDir.trim().length > 0 ? options.homeDir : os.homedir();
  return path.resolve(homeDir, '.yuna', 'tiny-models');
}

/**
 * 校验单个路径段。
 * @param value 原始值
 * @param label 字段名
 * @returns 安全路径段
 */
export function assertSafeSegment(value: string, label: string): string {
  /** 去空白后的路径段 */
  const segment = value.trim();
  if (
    segment.length === 0 ||
    segment.length > MAX_SEGMENT_LENGTH ||
    segment === '.' ||
    segment === '..' ||
    /[\\/:*?"<>|\0]/.test(segment) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(segment)
  ) {
    throw new TinyModelCacheError('invalid-path', `非法${label}: ${value}`);
  }
  return segment;
}

/**
 * 判断候选路径是否位于根目录内部。
 * @param root 根目录
 * @param target 候选路径
 * @returns 是否在根目录内部
 */
export function isInsideRoot(root: string, target: string): boolean {
  /** 相对路径 */
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * 校验真实路径仍位于根目录内部（防符号链接逃逸）。
 * @param root 根目录
 * @param target 候选路径
 * @returns 是否安全
 */
export function isRealPathInside(root: string, target: string): boolean {
  try {
    /** 真实根目录 */
    const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
    /** 真实目标路径 */
    const realTarget = fs.existsSync(target) ? fs.realpathSync(target) : path.resolve(target);
    return isInsideRoot(realRoot, realTarget);
  } catch {
    return false;
  }
}

/**
 * 将相对路径解析到根目录内部。
 * @param root 根目录
 * @param relative 相对路径
 * @returns 绝对路径
 */
export function resolveInsideRoot(root: string, relative: string): string {
  /** 根目录绝对路径 */
  const rootAbs = path.resolve(root);
  /** 目标绝对路径 */
  const target = path.resolve(rootAbs, relative);
  if (!isInsideRoot(rootAbs, target)) {
    throw new TinyModelCacheError('invalid-path', `路径逃逸缓存根: ${relative}`);
  }
  return target;
}

/**
 * 解析模型版本目录。
 * @param options 版本目录选项
 * @returns 版本目录绝对路径
 */
export function resolveTinyModelVersionDir(options: TinyModelVersionOptions): string {
  /** 安全模型键 */
  const modelKey = assertSafeSegment(options.modelKey, '模型键');
  /** 安全模型版本 */
  const version = assertSafeSegment(options.version, '模型版本');
  return resolveInsideRoot(options.cacheRoot, path.join(modelKey, version));
}
