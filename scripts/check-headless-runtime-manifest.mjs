#!/usr/bin/env node

/**
 * 校验 Headless 运行镜像的文件与依赖清单。
 * 只读取构建产物与部署配置，不修改任何文件。
 * 用法：node scripts/check-headless-runtime-manifest.mjs [--dist <dir>]
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { pathToFileURL } from 'node:url';

/** 仓库根目录 */
const ROOT = process.cwd();

/** 默认编译产物目录 */
const DEFAULT_DIST = path.join(ROOT, 'dist-server');

/** 运行时依赖清单 */
const MANIFEST_FILE = path.join(ROOT, 'deploy', 'nas', 'server-dependencies.json');

/** 运行时锁文件 */
const RUNTIME_LOCK_FILE = path.join(ROOT, 'deploy', 'nas', 'server-runtime-lock.yaml');

/** 可选运行时依赖，缺失时由内置实现回退 */
const OPTIONAL_RUNTIME_PACKAGES = new Set(['better-sqlite3']);

/** Node 内置模块集合 */
const BUILTINS = new Set(builtinModules);

/**
 * 解析受条件保护的 Electron 加载文件
 * @param {string} dist 编译产物目录
 * @returns {string} 文件路径
 */
const resolveGuardedElectronFile = (dist) =>
  path.join(dist, 'main', 'utils', 'electronRuntime.js');

/**
 * 解析命令行参数
 * @param {string[]} argv 参数
 * @returns {{ dist: string }} 参数
 */
const parseArgs = (argv) => {
  const options = { dist: DEFAULT_DIST };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--dist') {
      options.dist = path.resolve(argv[++index] ?? DEFAULT_DIST);
      continue;
    }
    throw new Error(`未知参数：${item}`);
  }
  return options;
};

/**
 * 提取模块所属包名
 * @param {string} id 模块标识
 * @returns {string} 包名
 */
const toPackageName = (id) => {
  if (id.startsWith('@')) {
    const [scope, name] = id.split('/');
    return `${scope}/${name}`;
  }
  return id.split('/')[0];
};

/**
 * 判断是否 Node 内置模块
 * @param {string} id 模块标识
 * @returns {boolean} 是否内置
 */
const isBuiltin = (id) =>
  id.startsWith('node:') || BUILTINS.has(id) || BUILTINS.has(toPackageName(id));

/**
 * 转义正则文本
 * @param {string} value 原始文本
 * @returns {string} 转义结果
 */
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 匹配 createRequire 返回值变量 */
const CREATE_REQUIRE_ASSIGN =
  /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\(\s*0\s*,\s*)?(?:[\w$]+\.)*createRequire\s*\)?\s*\(/g;

/**
 * 收集源码中的模块引用
 * @param {string} source 源码文本
 * @returns {Set<string>} 模块标识
 */
const collectModuleSpecifiers = (source) => {
  const specifiers = new Set();
  for (const match of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    specifiers.add(match[1]);
  }
  for (const match of source.matchAll(
    /require\.resolve\(\s*['"]([^'"]+)['"]\s*\)/g,
  )) {
    specifiers.add(match[1]);
  }
  const aliases = new Set();
  for (const match of source.matchAll(CREATE_REQUIRE_ASSIGN)) {
    aliases.add(match[1]);
  }
  for (const alias of aliases) {
    const pattern = new RegExp(
      `\\b${escapeRegExp(alias)}\\s*(?:\\.resolve)?\\s*\\(\\s*['"]([^'"]+)['"]\\s*\\)`,
      'g',
    );
    for (const match of source.matchAll(pattern)) {
      specifiers.add(match[1]);
    }
  }
  for (const match of source.matchAll(
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  )) {
    specifiers.add(match[1]);
  }
  return specifiers;
};

/**
 * 递归收集编译产物中的模块引用
 * @param {string} dir 目录
 * @param {Set<string>} result 结果
 * @returns {void}
 */
const collectRequires = (dir, result) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectRequires(full, result);
      continue;
    }
    if (!entry.name.endsWith('.js')) {
      continue;
    }
    const source = readFileSync(full, 'utf8');
    for (const id of collectModuleSpecifiers(source)) {
      result.add(`${full}\u0000${id}`);
    }
  }
};

/**
 * 读取并返回缺失项
 * @param {string[]} required 必需运行期包
 * @param {Record<string, string>} declared 清单依赖
 * @returns {string[]} 缺失包名
 */
const findMissingPackages = (required, declared) =>
  required.filter((name) => !declared[name]).sort();

/**
 * 校验 Dockerfile 与 .dockerignore 是否包含必需路径
 * @param {string[]} problems 问题列表
 * @returns {void}
 */
const checkDockerFiles = (problems) => {
  const dockerfilePath = path.join(ROOT, 'Dockerfile');
  const ignorePath = path.join(ROOT, '.dockerignore');
  const dockerfile = readFileSync(dockerfilePath, 'utf8');
  const ignore = readFileSync(ignorePath, 'utf8');
  const requiredDockerEntries = [
    'src/main',
    'src/shared',
    'src/server/web',
    'resources/download-plugins/trusted-keys.json',
    'deploy/nas/server-dependencies.json',
    'deploy/nas/server-runtime-lock.yaml',
    'dist-server/server/index.js',
  ];
  for (const entry of requiredDockerEntries) {
    if (!dockerfile.includes(entry)) {
      problems.push(`Dockerfile 缺少必需条目：${entry}`);
    }
  }
  const requiredIgnoreEntries = [
    '!package.json',
    '!pnpm-lock.yaml',
    '!pnpm-workspace.yaml',
    '!.npmrc',
    '!packages/**',
    '!patches/**',
    '!src/main',
    '!src/shared',
    '!resources/download-plugins/trusted-keys.json',
    '!deploy/nas/server-dependencies.json',
    '!deploy/nas/server-runtime-lock.yaml',
  ];
  const ignoreLines = ignore.split(/\r?\n/).map((line) => line.trim());
  for (const entry of requiredIgnoreEntries) {
    if (!ignoreLines.includes(entry)) {
      problems.push(`.dockerignore 未放行必需条目：${entry}`);
    }
  }
  const resource = path.join(
    ROOT,
    'resources',
    'download-plugins',
    'trusted-keys.json',
  );
  if (!existsSync(resource)) {
    problems.push('缺少运行时资源：resources/download-plugins/trusted-keys.json');
  }
};

/**
 * 主流程
 * @returns {void}
 */
const main = () => {
  const options = parseArgs(process.argv.slice(2));
  const problems = [];
  if (!existsSync(options.dist) || !statSync(options.dist).isDirectory()) {
    throw new Error(`未找到编译产物目录：${options.dist}，请先执行 pnpm run server:build`);
  }
  if (!existsSync(MANIFEST_FILE)) {
    throw new Error(`未找到运行时依赖清单：${MANIFEST_FILE}`);
  }
  if (!existsSync(RUNTIME_LOCK_FILE)) {
    throw new Error(`未找到运行时锁文件：${RUNTIME_LOCK_FILE}`);
  }

  const manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'));
  const declared = {
    ...(manifest.dependencies ?? {}),
    ...(manifest.optionalDependencies ?? {}),
  };

  const requires = new Set();
  collectRequires(options.dist, requires);
  const guardedElectronFile = resolveGuardedElectronFile(options.dist);
  const requiredPackages = new Set();
  for (const item of requires) {
    const [fromFile, id] = item.split('\u0000');
    if (id.startsWith('.') || id.startsWith('/')) {
      continue;
    }
    if (isBuiltin(id)) {
      continue;
    }
    if (id === 'electron') {
      if (path.resolve(fromFile) !== path.resolve(guardedElectronFile)) {
        problems.push(`未受 Headless 守卫保护的 Electron 引用：${fromFile}`);
      }
      const source = readFileSync(fromFile, 'utf8');
      if (!source.includes('process.versions.electron')) {
        problems.push(`Electron 可选加载缺少 process.versions.electron 守卫：${fromFile}`);
      }
      continue;
    }
    const packageName = toPackageName(id);
    if (OPTIONAL_RUNTIME_PACKAGES.has(packageName)) {
      continue;
    }
    requiredPackages.add(packageName);
  }

  const missing = findMissingPackages([...requiredPackages], declared);
  for (const name of missing) {
    problems.push(`运行时依赖清单缺少：${name}`);
  }

  checkDockerFiles(problems);

  if (problems.length > 0) {
    for (const problem of problems) {
      process.stderr.write(`- ${problem}\n`);
    }
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    `Headless 运行时清单校验通过：编译文件 ${requires.size} 个引用，运行期包 ${requiredPackages.size} 个，清单声明 ${Object.keys(declared).length} 个。\n`,
  );
};

export { collectModuleSpecifiers, resolveGuardedElectronFile };

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 2;
  }
}
