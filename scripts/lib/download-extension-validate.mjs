#!/usr/bin/env node

/**
 * 扩展打包校验：清单结构与浏览器差异、产物文件清单、可复现 zip。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import {
  PACKAGE_DIRS,
  PACKAGE_ROOT_FILES,
  REQUIRED_ICONS,
  ZIP_DATE,
  fail,
  isExcludedPath,
} from './download-extension-files.mjs';

/**
 * 校验单个浏览器清单的结构与差异
 * @param {{ flavor: string; manifest: Record<string, unknown> }} input 校验入参
 * @returns {void}
 */
export function validateManifest({ flavor, manifest }) {
  if (manifest.manifest_version !== 3) {
    fail(`${flavor} 清单 manifest_version 必须为 3`);
  }
  for (const key of ['name', 'version', 'description']) {
    if (typeof manifest[key] !== 'string' || !manifest[key]) {
      fail(`${flavor} 清单缺少 ${key}`);
    }
  }
  const background = manifest.background ?? {};
  const permissions = manifest.permissions ?? [];
  const hostPermissions = manifest.host_permissions ?? [];
  if (flavor === 'chrome' || flavor === 'edge') {
    if (typeof background.service_worker !== 'string') {
      fail('Chrome 清单缺少 background.service_worker');
    }
    if (background.scripts !== undefined) {
      fail('Chrome 清单不应包含 background.scripts');
    }
    if (typeof manifest.minimum_chrome_version !== 'string') {
      fail('Chrome 清单缺少 minimum_chrome_version');
    }
    if (manifest.browser_specific_settings !== undefined) {
      fail('Chrome 清单不应包含 browser_specific_settings');
    }
    if (permissions.includes('webRequestBlocking')) {
      fail('Chrome 清单不应申请 webRequestBlocking');
    }
    if (!hostPermissions.includes('<all_urls>')) {
      fail('Chrome 清单 host_permissions 必须包含 <all_urls>');
    }
    return;
  }
  if (!Array.isArray(background.scripts) || background.scripts.length === 0) {
    fail('Firefox 清单缺少 background.scripts');
  }
  if (background.service_worker !== undefined) {
    fail('Firefox 清单不应包含 background.service_worker');
  }
  if (!permissions.includes('webRequestBlocking')) {
    fail('Firefox 清单必须申请 webRequestBlocking');
  }
  const geckoId = manifest.browser_specific_settings?.gecko?.id;
  if (typeof geckoId !== 'string' || !geckoId) {
    fail('Firefox 清单缺少 browser_specific_settings.gecko.id');
  }
  if (manifest.minimum_chrome_version !== undefined) {
    fail('Firefox 清单不应包含 minimum_chrome_version');
  }
  const loopback = /^https?:\/\/(127\.0\.0\.1|localhost)\//;
  if (!hostPermissions.every((item) => loopback.test(item))) {
    fail('Firefox 清单授权只能包含本机回环地址');
  }
  const extensionCsp = manifest.content_security_policy?.extension_pages;
  if (
    typeof extensionCsp !== 'string' ||
    !/(?:^|;)\s*connect-src\s+[^;]*(?:\*|ws:)/.test(extensionCsp)
  ) {
    fail('Firefox 清单缺少允许 WebSocket 的 connect-src');
  }
}

/**
 * 校验产物文件清单不含测试或临时文件
 * @param {string[]} files 相对文件路径
 * @returns {void}
 */
export function validateFileList(files) {
  if (files.length === 0) {
    fail('产物文件清单为空');
  }
  for (const file of files) {
    const root = file.split('/')[0];
    const allowedRoot = PACKAGE_ROOT_FILES.includes(file);
    if (!allowedRoot && !PACKAGE_DIRS.includes(root)) {
      fail(`产物包含非预期文件：${file}`);
    }
    if (isExcludedPath(file)) {
      fail(`产物包含测试或临时文件：${file}`);
    }
  }
  for (const dir of PACKAGE_DIRS) {
    if (!files.some((file) => file.startsWith(`${dir}/`))) {
      fail(`产物缺少 ${dir}/ 内容`);
    }
  }
  for (const icon of REQUIRED_ICONS) {
    if (!files.includes(icon)) {
      fail(`产物缺少图标：${icon}`);
    }
  }
}

/**
 * 生成可复现 zip 并校验条目
 * @param {{ packageDir: string; files: string[] }} input 打包入参
 * @returns {Promise<Buffer>}
 */
export async function buildZip({ packageDir, files }) {
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file, readFileSync(join(packageDir, file)), {
      date: ZIP_DATE,
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
      createFolders: false,
    });
  }
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    platform: 'UNIX',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
    createFolders: false,
  });
  const reloaded = await JSZip.loadAsync(buffer);
  const entries = Object.keys(reloaded.files).sort();
  const expected = [...files].sort();
  if (entries.join('\n') !== expected.join('\n')) {
    fail(`zip 条目与文件清单不一致：${packageDir}`);
  }
  return buffer;
}
