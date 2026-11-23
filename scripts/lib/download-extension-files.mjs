#!/usr/bin/env node

/**
 * 扩展打包文件操作：路径常量、文件列举、目录复制与清单引用收集。
 */

import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// 仓库根目录
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

// 扩展源码目录
export const SOURCE_DIR = join(ROOT, 'resources/download-extension');

// 打包输出目录（可由环境变量指向临时目录以做可复现校验）
export const OUTPUT_DIR = process.env.YUNA_EXTENSION_OUTPUT_DIR
  ? isAbsolute(process.env.YUNA_EXTENSION_OUTPUT_DIR)
    ? resolve(process.env.YUNA_EXTENSION_OUTPUT_DIR)
    : resolve(ROOT, process.env.YUNA_EXTENSION_OUTPUT_DIR)
  : join(ROOT, 'dist-download-extension');

// 打包目录根级允许出现的文件
export const PACKAGE_ROOT_FILES = ['manifest.json', 'extension-id.json'];

// 打进产物的资源目录
export const PACKAGE_DIRS = ['icons', 'src', 'shared', 'vendor'];

// 必须存在的图标
export const REQUIRED_ICONS = [
  'icons/16.png',
  'icons/32.png',
  'icons/48.png',
  'icons/128.png',
];

// 固定 zip 时间戳，保证产物可复现
export const ZIP_DATE = new Date('1980-01-01T00:00:00Z');

// 必须排除的目录名
const EXCLUDED_NAMES = new Set([
  '__tests__',
  'node_modules',
  '.DS_Store',
  'Thumbs.db',
]);

// 必须排除的文件后缀
const EXCLUDED_SUFFIXES = [
  '.test.js',
  '.test.mjs',
  '.test.ts',
  '.spec.js',
  '.spec.mjs',
  '.spec.ts',
  '.tmp',
  '.log',
];

/**
 * 抛出可读错误
 * @param {string} message 错误信息
 * @returns {never}
 */
export function fail(message) {
  throw new Error(message);
}

/**
 * 读取并解析 JSON 文件
 * @param {string} filePath 文件路径
 * @returns {Record<string, unknown>}
 */
export function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    fail(`无法解析 JSON：${filePath}（${detail}）`);
  }
}

/**
 * 判断相对路径是否属于排除项
 * @param {string} relativePath 相对路径（正斜杠）
 * @returns {boolean}
 */
export function isExcludedPath(relativePath) {
  const segments = relativePath.split('/');
  if (segments.some((segment) => EXCLUDED_NAMES.has(segment))) {
    return true;
  }
  const lower = relativePath.toLowerCase();
  return EXCLUDED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/**
 * 复制扩展资源目录到目标目录
 * @param {string} targetDir 目标目录
 * @returns {void}
 */
export function copyPackageDirs(targetDir) {
  for (const dir of PACKAGE_DIRS) {
    const source = join(SOURCE_DIR, dir);
    if (!existsSync(source)) {
      fail(`扩展资源目录缺失：${dir}`);
    }
    cpSync(source, join(targetDir, dir), {
      recursive: true,
      filter: (src) =>
        !isExcludedPath(relative(SOURCE_DIR, src).split(sep).join('/')),
    });
  }
}

/**
 * 递归列出目录下的文件（正斜杠相对路径，已排序）
 * @param {string} dir 当前目录
 * @param {string} base 基准目录
 * @returns {string[]}
 */
export function listFiles(dir, base = dir) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
    if (a.name === b.name) {
      return 0;
    }
    return a.name < b.name ? -1 : 1;
  });
  const files = [];
  for (const entry of entries) {
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_NAMES.has(entry.name)) {
        continue;
      }
      files.push(...listFiles(absolute, base));
    } else if (entry.isFile()) {
      const relativePath = relative(base, absolute).split(sep).join('/');
      if (!isExcludedPath(relativePath)) {
        files.push(relativePath);
      }
    }
  }
  return files;
}

/**
 * 收集清单直接引用的文件
 * @param {Record<string, unknown>} manifest 扩展清单
 * @returns {string[]}
 */
export function collectReferencedFiles(manifest) {
  const files = new Set();
  const background = manifest.background ?? {};
  if (typeof background.service_worker === 'string') {
    files.add(background.service_worker);
  }
  for (const script of background.scripts ?? []) {
    files.add(script);
  }
  const action = manifest.action ?? {};
  if (typeof action.default_popup === 'string') {
    files.add(action.default_popup);
  }
  for (const icon of Object.values(action.default_icon ?? {})) {
    files.add(icon);
  }
  if (typeof manifest.options_ui?.page === 'string') {
    files.add(manifest.options_ui.page);
  }
  for (const icon of Object.values(manifest.icons ?? {})) {
    files.add(icon);
  }
  return Array.from(files);
}
