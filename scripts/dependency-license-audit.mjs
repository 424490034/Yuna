#!/usr/bin/env node

/**
 * 汇总生产依赖的许可证分布、异常许可证、重复版本与安装体积。
 * 只读取 pnpm-lock.yaml 与已安装 node_modules，不修改依赖。
 * 用法：node scripts/dependency-license-audit.mjs [--json] [--out <file>] [--skip-size]
 */

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

// 仓库根目录
const ROOT = process.cwd();

// 依赖锁文件
const LOCK_FILE = path.join(ROOT, 'pnpm-lock.yaml');

// 宽松许可证
const PERMISSIVE =
  /^(MIT|Apache-2\.0|ISC|BSD|BSD-2-Clause|BSD-3-Clause|0BSD|BlueOak-1\.0\.0|Unlicense|CC0-1\.0|Python-2\.0|MIT\/X11)$/;

// 需人工关注的许可证
const ATTENTION =
  /GPL|AGPL|LGPL|SSPL|BUSL|CC-BY-NC|CC-BY-4\.0|MPL|EPL|AFL|UNKNOWN|UNLICENSED|NOASSERTION/i;

/**
 * 解析参数
 * @param {string[]} argv 参数
 * @returns {{ json: boolean, out: string, skipSize: boolean }} 参数
 */
const parseArgs = (argv) => {
  const options = { json: false, out: '', skipSize: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--json') options.json = true;
    else if (item === '--skip-size') options.skipSize = true;
    else if (item === '--out') options.out = argv[++index] ?? '';
    else throw new Error(`未知参数：${item}`);
  }
  return options;
};

// 拆分包标识
const splitKey = (key) => {
  const at = key.startsWith('@') ? key.indexOf('@', 1) : key.indexOf('@');
  return at < 0
    ? { name: key, version: '' }
    : { name: key.slice(0, at), version: key.slice(at + 1) };
};

// 去掉 peer 后缀
const stripPeers = (value) => String(value).split('(')[0];

// 解析单个依赖引用
const resolveDep = (name, ref, snapshots, index) => {
  const value = String(ref);
  if (value.startsWith('link:')) return { link: value.slice(5) };
  if (value.startsWith('npm:')) {
    const target = value.slice(4);
    const at = target.lastIndexOf('@');
    return { id: `${target.slice(0, at)}@${target.slice(at + 1)}` };
  }
  const direct = `${name}@${value}`;
  if (snapshots[direct]) return { key: direct, id: `${name}@${stripPeers(value)}` };
  const id = `${name}@${stripPeers(value)}`;
  const keys = index.get(id);
  return keys?.length ? { key: keys[0], id } : { id };
};

/**
 * 计算生产依赖闭包
 * @param {Record<string, unknown>} lock 锁文件
 * @returns {{ ids: Set<string>, directIds: Set<string>, workspaceCount: number }} 生产依赖层级
 */
const collectProduction = (lock) => {
  const snapshots = lock.snapshots ?? {};
  const importers = lock.importers ?? {};
  const index = new Map();
  for (const key of Object.keys(snapshots)) {
    const { name, version } = splitKey(key);
    const id = `${name}@${stripPeers(version)}`;
    index.set(id, [...(index.get(id) ?? []), key]);
  }

  const visited = new Map();
  const directIds = new Set();
  const workspaceQueue = ['.'];
  const visitedWorkspace = new Set(['.']);

  // 记录并遍历工作区包
  const pushWorkspace = (link) => {
    if (!visitedWorkspace.has(link)) {
      visitedWorkspace.add(link);
      workspaceQueue.push(link);
    }
  };

  // 递归遍历快照
  const walk = (key, id) => {
    if (!key || visited.has(key)) return;
    visited.set(key, id);
    const entry = snapshots[key];
    if (!entry) return;
    for (const deps of [entry.dependencies, entry.optionalDependencies]) {
      if (!deps) continue;
      for (const [name, ref] of Object.entries(deps)) {
        const resolved = resolveDep(name, ref, snapshots, index);
        if (resolved.link) pushWorkspace(resolved.link);
        else walk(resolved.key, resolved.id);
      }
    }
  };

  while (workspaceQueue.length > 0) {
    const importer = importers[workspaceQueue.shift()];
    if (!importer) continue;
    for (const deps of [importer.dependencies, importer.optionalDependencies]) {
      if (!deps) continue;
      for (const [name, entry] of Object.entries(deps)) {
        const resolved = resolveDep(name, entry?.version ?? entry, snapshots, index);
        if (resolved.link) {
          pushWorkspace(resolved.link);
          continue;
        }
        walk(resolved.key, resolved.id);
        if (resolved.id) {
          directIds.add(resolved.id);
        }
      }
    }
  }
  return {
    ids: new Set(visited.values()),
    directIds,
    workspaceCount: visitedWorkspace.size,
  };
};

/**
 * 读取已安装包目录
 * @returns {string[]} 目录列表
 */
const readInstalledPaths = () => {
  const isWindows = process.platform === 'win32';
  const command = isWindows ? process.env.ComSpec || 'cmd.exe' : 'pnpm';
  const args = isWindows
    ? ['/d', '/s', '/c', 'pnpm list --prod --depth Infinity --parseable']
    : ['list', '--prod', '--depth', 'Infinity', '--parseable'];
  const raw = execFileSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item && item !== ROOT);
};

// 计算目录体积
const dirSize = (dir) => {
  let total = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) {
        try {
          total += statSync(full).size;
        } catch {
          // 忽略无法读取的文件
        }
      }
    }
  }
  return total;
};

// 从许可证文件推断
const detectLicenseFile = (dir) => {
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
      text = readFileSync(path.join(dir, entry.name), 'utf8').slice(0, 4000);
    } catch {
      continue;
    }
    const hit = patterns.find(([pattern]) => pattern.test(text));
    if (hit) return hit[1];
  }
  return '';
};

/**
 * 读取包许可证
 * @param {Record<string, unknown>} pkg package.json
 * @param {string} dir 包目录
 * @returns {string} 许可证
 */
const readLicense = (pkg, dir) => {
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
};

/**
 * 汇总许可证、重复版本与体积
 * @param {{ ids: Set<string>, directIds: Set<string>, workspaceCount: number }} production 生产依赖层级
 * @param {string[]} paths 已安装目录
 * @param {boolean} skipSize 是否跳过体积
 * @returns {Record<string, unknown>} 汇总结果
 */
const summarize = (production, paths, skipSize) => {
  const ids = production.ids;
  const installed = new Map();
  const installedByName = new Map();
  for (const dir of paths) {
    try {
      const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      const item = {
        name: pkg.name,
        version: pkg.version,
        dir,
        license: readLicense(pkg, dir),
      };
      installed.set(`${pkg.name}@${pkg.version}`, item);
      installedByName.set(pkg.name, [...(installedByName.get(pkg.name) ?? []), item]);
    } catch {
      // 忽略非标准目录
    }
  }

  const items = [];
  const unresolved = [];
  for (const id of ids) {
    let item = installed.get(id);
    if (!item && id.includes('://')) {
      const { name, version } = splitKey(id);
      const match = String(version).match(/\d+\.\d+\.\d+/);
      if (match) item = installedByName.get(name)?.find((it) => it.version === match[0]);
    }
    if (!item) {
      unresolved.push(id);
      continue;
    }
    items.push({
      name: item.name,
      version: item.version,
      license: item.license,
      size: skipSize ? 0 : dirSize(item.dir),
    });
  }

  const licenseCounts = {};
  for (const item of items) {
    licenseCounts[item.license] = (licenseCounts[item.license] ?? 0) + 1;
  }

  const versionsByName = new Map();
  for (const item of items) {
    const versions = versionsByName.get(item.name) ?? new Set();
    versions.add(item.version);
    versionsByName.set(item.name, versions);
  }
  const duplicates = [...versionsByName.entries()]
    .filter(([, versions]) => versions.size > 1)
    .map(([name, versions]) => ({ name, versions: [...versions].sort() }))
    .sort((a, b) => b.versions.length - a.versions.length || a.name.localeCompare(b.name));

  const anomalies = items
    .filter((item) => !PERMISSIVE.test(item.license) && ATTENTION.test(item.license))
    .map((item) => ({
      name: item.name,
      version: item.version,
      license: item.license,
      sizeMB: Number((item.size / 1024 / 1024).toFixed(2)),
    }))
    .sort((a, b) => b.sizeMB - a.sizeMB);

  const largest = skipSize
    ? []
    : [...items]
        .sort((a, b) => b.size - a.size)
        .slice(0, 15)
        .map((item) => ({
          name: item.name,
          version: item.version,
          license: item.license,
          sizeMB: Number((item.size / 1024 / 1024).toFixed(2)),
        }));

  return {
    generatedAt: new Date().toISOString(),
    productionPackages: ids.size,
    directPackages: production.directIds.size,
    transitivePackages: Math.max(0, ids.size - production.directIds.size),
    workspaceCount: production.workspaceCount,
    inspectedPackages: items.length,
    unresolved,
    totalSizeMB: Number((items.reduce((sum, item) => sum + item.size, 0) / 1024 / 1024).toFixed(2)),
    licenseCounts: Object.fromEntries(
      Object.entries(licenseCounts).sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      ),
    ),
    anomalies,
    duplicateCount: duplicates.length,
    duplicates,
    largest,
  };
};

/**
 * 生成 Markdown
 * @param {Record<string, unknown>} summary 汇总结果
 * @returns {string} Markdown
 */
const buildMarkdown = (summary) => {
  const lines = [
    '# 生产依赖许可证与重复依赖审计',
    '',
    `生成时间：${summary.generatedAt}`,
    '',
    `- 生产依赖闭包：${summary.productionPackages}`,
    `- 直接生产依赖：${summary.directPackages}`,
    `- 传递生产依赖：${summary.transitivePackages}`,
    `- workspace 导入器：${summary.workspaceCount}`,
    `- 已检查安装包：${summary.inspectedPackages}`,
    `- 未安装（跨平台可选依赖）：${summary.unresolved.length}`,
    `- 安装体积：${summary.totalSizeMB} MB`,
    `- 许可证种类：${Object.keys(summary.licenseCounts).length}`,
    `- 多版本依赖名：${summary.duplicateCount}`,
    '',
    '## 依赖层级',
    '',
    '| 层级 | 包数量 |',
    '| --- | --- |',
    `| 直接依赖 | ${summary.directPackages} |`,
    `| 传递依赖 | ${summary.transitivePackages} |`,
    `| 合计 | ${summary.productionPackages} |`,
    '',
    '## 许可证分布',
    '',
    '| 许可证 | 包数量 |',
    '| --- | --- |',
  ];
  for (const [license, count] of Object.entries(summary.licenseCounts)) {
    lines.push(`| ${license} | ${count} |`);
  }
  lines.push('', '## 需要关注的许可证', '');
  if (summary.anomalies.length === 0) lines.push('无。');
  else {
    lines.push('| 包 | 版本 | 许可证 | 体积(MB) |', '| --- | --- | --- | --- |');
    for (const item of summary.anomalies) {
      lines.push(`| ${item.name} | ${item.version} | ${item.license} | ${item.sizeMB} |`);
    }
  }
  lines.push('', '## 多版本依赖（前 20）', '');
  if (summary.duplicates.length === 0) lines.push('无。');
  else {
    lines.push('| 包 | 版本 |', '| --- | --- |');
    for (const item of summary.duplicates.slice(0, 20)) {
      lines.push(`| ${item.name} | ${item.versions.join(', ')} |`);
    }
  }
  lines.push('', '## 体积前 15', '');
  if (summary.largest.length === 0) lines.push('已跳过体积统计。');
  else {
    lines.push('| 包 | 版本 | 许可证 | 体积(MB) |', '| --- | --- | --- | --- |');
    for (const item of summary.largest) {
      lines.push(`| ${item.name} | ${item.version} | ${item.license} | ${item.sizeMB} |`);
    }
  }
  lines.push('', '## 未安装的跨平台可选依赖', '');
  if (summary.unresolved.length === 0) lines.push('无。');
  else {
    for (const id of summary.unresolved.slice(0, 40)) {
      lines.push(`- ${id}`);
    }
    if (summary.unresolved.length > 40) {
      lines.push(`- 其余 ${summary.unresolved.length - 40} 项见 JSON 输出`);
    }
  }
  return `${lines.join('\n')}\n`;
};

/**
 * 主流程
 */
const main = () => {
  const options = parseArgs(process.argv.slice(2));
  if (!existsSync(LOCK_FILE)) throw new Error(`未找到 ${LOCK_FILE}`);
  const require = createRequire(path.join(ROOT, 'package.json'));
  const lock = require('yaml').parse(readFileSync(LOCK_FILE, 'utf8'));
  const summary = summarize(collectProduction(lock), readInstalledPaths(), options.skipSize);
  const markdown = buildMarkdown(summary);
  if (options.out) {
    const outPath = path.resolve(options.out);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, markdown, 'utf8');
    process.stdout.write(`输出：${outPath}\n`);
  }
  process.stdout.write(options.json ? `${JSON.stringify(summary, null, 2)}\n` : markdown);
};

try {
  main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
