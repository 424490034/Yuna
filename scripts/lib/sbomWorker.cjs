'use strict';

const fs = require('node:fs');
const path = require('node:path');

// info 许可证文件名匹配
const LICENSE_FILE_PATTERN = /^(licen[cs]e|copying)(\.|$)/i;

// info 许可证文本特征
const LICENSE_TEXT_PATTERNS = [
  [/MIT License|Permission is hereby granted, free of charge/i, 'MIT'],
  [/Apache License\s+Version 2\.0/i, 'Apache-2.0'],
  [/GNU LESSER GENERAL PUBLIC LICENSE/i, 'LGPL'],
  [/GNU GENERAL PUBLIC LICENSE/i, 'GPL'],
  [/Redistribution and use in source and binary forms/i, 'BSD'],
  [/Permission to use, copy, modify, and\/or distribute this software/i, 'ISC'],
];

/**
 * 从目录中的许可证文件识别许可证
 * @param {string} dir 包目录
 * @returns {string} 许可证标识，无法识别返回空字符串
 */
function detectLicenseFile(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return '';
  }
  for (const entry of entries) {
    if (!entry.isFile() || !LICENSE_FILE_PATTERN.test(entry.name)) continue;
    let text = '';
    try {
      text = fs.readFileSync(path.join(dir, entry.name), 'utf8').slice(0, 4000);
    } catch {
      continue;
    }
    const hit = LICENSE_TEXT_PATTERNS.find(([pattern]) => pattern.test(text));
    if (hit) return hit[1];
  }
  return '';
}

/**
 * 读取包声明的许可证
 * @param {Record<string, unknown>} pkg 包清单
 * @param {string} dir 包目录
 * @returns {string} 许可证标识
 */
function readPackageLicense(pkg, dir) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license === 'object' && typeof pkg.license.type === 'string') {
    return pkg.license.type;
  }
  if (Array.isArray(pkg.licenses)) {
    const value = pkg.licenses
      .map((item) => (typeof item === 'string' ? item : item && typeof item.type === 'string' ? item.type : ''))
      .filter(Boolean)
      .join(' OR ');
    if (value) return value;
  }
  return detectLicenseFile(dir) || 'UNKNOWN';
}

/**
 * 扫描 node_modules 收集已安装包
 * @param {string} nodeModulesDir node_modules 根目录
 * @returns {Array<{name: string, version: string, license: string, homepage?: string}>} 包列表
 */
function collectInstalledPackages(nodeModulesDir) {
  const installed = [];
  const seen = new Set();
  const visitedDirs = new Set();

  /**
   * 递归遍历目录
   * @param {string} dir 当前目录
   * @param {number} depth 当前深度
   */
  function walk(dir, depth) {
    if (depth > 4) return;
    let realDir;
    try {
      realDir = fs.realpathSync(dir);
    } catch {
      return;
    }
    if (visitedDirs.has(realDir)) return;
    visitedDirs.add(realDir);
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === '.bin' || entry.name === '.cache' || entry.name === '.bun') continue;
      const fullDir = path.join(dir, entry.name);
      if (entry.name.startsWith('@')) {
        walk(fullDir, depth);
        continue;
      }
      const manifestPath = path.join(fullDir, 'package.json');
      if (fs.existsSync(manifestPath)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (typeof pkg.name !== 'string' || typeof pkg.version !== 'string') continue;
          const key = `${pkg.name}@${pkg.version}`;
          if (!seen.has(key)) {
            seen.add(key);
            installed.push({
              name: pkg.name,
              version: pkg.version,
              license: readPackageLicense(pkg, fullDir),
              homepage: typeof pkg.homepage === 'string' ? pkg.homepage : undefined,
            });
          }
        } catch {
          // info 非标准包目录忽略
        }
      }
      const nested = path.join(fullDir, 'node_modules');
      if (fs.existsSync(nested)) walk(nested, depth + 1);
    }
  }

  walk(nodeModulesDir, 0);
  installed.sort((left, right) => left.name.localeCompare(right.name) || left.version.localeCompare(right.version));
  return installed;
}

module.exports = { collectInstalledPackages };
