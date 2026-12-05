#!/usr/bin/env node

/**
 * 生成桌面安装包随包文档所依赖的依赖清单与 SPDX SBOM。
 * 优先来源为 pnpm 生产依赖与许可证清单，pnpm 本地索引缺失时回退为已安装依赖扫描。
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sbomGroups from './lib/sbomGroups.cjs';
import sbomWorker from './lib/sbomWorker.cjs';

// 仓库根目录
const ROOT = process.cwd();
// 输出目录
const OUTPUT_DIR = join(ROOT, 'build', 'legal');
// 许可证分组与 SPDX 构造逻辑
const { groupInstalledPackages, mergeLicenseGroups, buildPackages, buildLicenseReport } = sbomGroups;
// info worker 依赖扫描
const { collectInstalledPackages } = sbomWorker;

/**
 * 读取项目版本号
 * @returns {string} 版本号
 */
function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * 执行命令并返回标准输出
 * @param {string} command 命令
 * @param {string[]} args 参数
 * @returns {string} 标准输出
 */
function runCommand(command, args) {
  return execFileSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** Windows 下通过 cmd 执行 pnpm 子命令 */
function runPnpm(args) {
  if (process.platform === 'win32') {
    const command = process.env.ComSpec || 'cmd.exe';
    return runCommand(command, ['/d', '/s', '/c', `pnpm ${args}`]);
  }
  return runCommand('pnpm', args.split(' '));
}

/**
 * 读取 pnpm 生产依赖许可证分组
 * @returns {Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} 许可证分组
 */
function readPnpmLicenseGroups() {
  const raw = runPnpm('licenses list --json --prod');
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

/**
 * 从许可证文件推断许可证类型
 * @param {string} dir 依赖目录
 * @returns {string} 许可证类型，无法识别返回空字符串
 */
function detectLicenseFile(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return '';
  }
  const patterns = [
    [/MIT License|Permission is hereby granted, free of charge/i, 'MIT'],
    [/Apache License\s+Version 2\.0/i, 'Apache-2.0'],
    [/GNU LESSER GENERAL PUBLIC LICENSE/i, 'LGPL'],
    [/GNU GENERAL PUBLIC LICENSE/i, 'GPL'],
    [/Redistribution and use in source and binary forms/i, 'BSD'],
    [/Permission to use, copy, modify, and\/or distribute this software/i, 'ISC'],
  ];
  for (const entry of entries) {
    if (!entry.isFile() || !/^(licen[cs]e|copying)(\.|$)/i.test(entry.name)) continue;
    let text = '';
    try {
      text = readFileSync(join(dir, entry.name), 'utf8').slice(0, 4000);
    } catch {
      continue;
    }
    const hit = patterns.find(([pattern]) => pattern.test(text));
    if (hit) return hit[1];
  }
  return '';
}

/**
 * 读取依赖声明的许可证
 * @param {Record<string, unknown>} pkg 依赖 package.json
 * @param {string} dir 依赖目录
 * @returns {string} 许可证
 */
function readPackageLicense(pkg, dir) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license?.type) return String(pkg.license.type);
  if (Array.isArray(pkg.licenses)) {
    const value = pkg.licenses
      .map((item) => (typeof item === 'string' ? item : item?.type))
      .filter(Boolean)
      .join(' OR ');
    if (value) return value;
  }
  return detectLicenseFile(dir) || 'UNKNOWN';
}

/**
 * 读取生产依赖的已安装目录
 * @returns {string[]} 依赖目录列表
 */
function readInstalledPaths() {
  const raw = runPnpm('list --prod --depth Infinity --parseable');
  return raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item && resolve(item) !== resolve(ROOT));
}

/**
 * 扫描已安装依赖并归并许可证分组（pnpm 许可证索引缺失时的回退路径）
 * @returns {Record<string, Array<{name: string, versions: string[], license: string, homepage?: string}>>} 许可证分组
 */
function readInstalledLicenseGroups() {
  const installed = [];
  for (const dir of readInstalledPaths()) {
    try {
      const info = statSync(dir);
      if (!info.isDirectory()) continue;
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      installed.push({
        name: pkg.name,
        version: pkg.version,
        license: readPackageLicense(pkg, dir),
        homepage: typeof pkg.homepage === 'string' ? pkg.homepage : undefined,
      });
    } catch {
      // 非标准目录或损坏 package.json 时跳过
    }
  }
  if (installed.length === 0) {
    throw new Error('未扫描到已安装的生产依赖');
  }
  return groupInstalledPackages(installed);
}

/**
 * 读取许可证分组，pnpm 索引不可用时回退到已安装依赖扫描
 * @returns {Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} 许可证分组
 */
function readLicenseGroups() {
  try {
    return readPnpmLicenseGroups();
  } catch (error) {
    console.warn(
      `[sbom] pnpm 许可证索引不可用，回退扫描已安装依赖：${error instanceof Error ? error.message : String(error)}`,
    );
    return readInstalledLicenseGroups();
  }
}

/**
 * 读取 worker/native 依赖的许可证分组
 * @returns {Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} 许可证分组
 */
function readWorkerLicenseGroups() {
  // info worker 依赖安装目录
  const workerModules = join(ROOT, 'build', 'ide-tool-poc', 'node_modules');
  if (!existsSync(workerModules)) {
    console.warn('[sbom] worker 依赖未安装，跳过 worker/native 条目');
    return {};
  }
  const installed = collectInstalledPackages(workerModules);
  if (installed.length === 0) {
    console.warn('[sbom] worker 依赖扫描为空，跳过 worker/native 条目');
    return {};
  }
  const groups = groupInstalledPackages(installed);
  console.log(`[sbom] worker/native 依赖 ${installed.length} 条`);
  return groups;
}

/** 生成 SBOM 与许可证清单 */
function main() {
  const version = readVersion();
  const groups = mergeLicenseGroups(readLicenseGroups(), readWorkerLicenseGroups());
  const packages = buildPackages(groups);
  const now = new Date().toISOString();
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: `yuna-${version}`,
    documentNamespace: `https://github.com/424490034/yuan-platform/sbom/${version}/${Date.now()}`,
    creationInfo: {
      created: now,
      creators: ['Tool: yuna-generate-sbom'],
    },
    packages,
  };

  mkdirSync(OUTPUT_DIR, { recursive: true });
  writeFileSync(join(OUTPUT_DIR, 'sbom.spdx.json'), `${JSON.stringify(sbom, null, 2)}\n`, 'utf8');
  writeFileSync(join(OUTPUT_DIR, 'THIRD_PARTY_LICENSES.txt'), buildLicenseReport(groups), 'utf8');

  console.log(`[sbom] 已生成 ${packages.length} 个依赖包条目`);
}

// 仅作为脚本直接执行时生成文件，测试导入时不产生副作用
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
