#!/usr/bin/env node
// info 平台原生包矩阵校验脚本：只读检查 yuna Rust natives 主包与平台 leaf 的存在性、版本一致性
// info 用法：node scripts/natives-matrix.mjs [--root <dir>] [--platform <tag|all|current>] [--check] [--json]
// info 退出码：0 通过 / 1 校验失败 / 2 参数错误

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 脚本所在目录 */
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根目录（脚本位于 scripts/ 下） */
export const APP_ROOT = path.resolve(SCRIPT_DIR, '..');

/** 目标平台矩阵（固定顺序，便于 CI 输出比对） */
export const NATIVE_PLATFORMS = Object.freeze([
  'win32-x64',
  'win32-arm64',
  'darwin-x64',
  'darwin-arm64',
  'linux-x64',
  'linux-arm64',
]);

// 平台 leaf 必须与主包同版本；版本不一致一律 fail-loud，不允许跨版本回退
/** 默认探测根（相对仓库根，按优先级排列） */
const DEFAULT_ROOT_CANDIDATES = Object.freeze([
  path.join('build', 'ide', 'vendor'),
  path.join('build', 'ide', 'dist', 'node_modules'),
  path.join('build', 'ide-tool-poc', 'node_modules'),
]);
/** 内置原生包作用域目录名 */
const SCOPE = '@yuna-platform';
/** 内置原生 JS 主包名 */
const NATIVES_NAME = 'ide-natives';
/** 平台 leaf 包名前缀 */
const LEAF_PREFIX = 'ide-natives-';
/** 旧 npm 原生包作用域目录名 */
const LEGACY_SCOPE = '@oh-my-pi';
/** 旧 npm 平台 leaf 包名前缀 */
const LEGACY_LEAF_PREFIX = 'pi-natives-';

/** 命令行帮助文本 */
const USAGE = [
  '平台原生包矩阵校验',
  '',
  '用法：node scripts/natives-matrix.mjs [选项]',
  '  --root <dir>        指定根目录（默认探测 build/ide/vendor、build/ide/dist/node_modules、build/ide-tool-poc/node_modules）',
  '  --platform <p>      平台标签（可重复或逗号分隔；支持 all/current；默认 current，--check 默认 all）',
  '  --check             CI 门禁模式：未指定 --platform 时校验全部六个平台',
  '  --json              输出结构化 JSON，便于 CI 解析',
  '  -h, --help          显示帮助',
  '',
  '退出码：0 通过；1 缺失或版本不一致；2 参数错误',
].join('\n');

/**
 * 读取 JSON 文件
 * @param {string} filePath 文件路径
 * @returns {Record<string, unknown> | null} JSON 对象；不存在或解析失败返回 null
 */
function readJsonFile(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 判断是否为非空字符串
 * @param {unknown} value 待判断值
 * @returns {boolean} 是否非空字符串
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * 判断目录下是否存在内置原生主包
 * @param {string} layoutRoot 布局根目录
 * @returns {boolean} 是否存在
 */
function hasNativesScope(layoutRoot) {
  return existsSync(path.join(layoutRoot, SCOPE, NATIVES_NAME, 'package.json'));
}

/**
 * 列出显式根目录可能对应的布局根
 * @param {string} root 用户传入的根目录
 * @returns {string[]} 去重后的候选布局根
 */
function listExplicitLayoutCandidates(root) {
  const candidates = [
    root,
    path.join(root, 'node_modules'),
    path.join(root, 'build', 'ide', 'vendor'),
    path.join(root, 'build', 'ide', 'dist', 'node_modules'),
    path.join(root, 'build', 'ide-tool-poc', 'node_modules'),
  ];
  return [...new Set(candidates.map((item) => path.resolve(item)))];
}

/**
 * 解析显式根目录对应的布局根
 * @param {string} root 用户传入的根目录
 * @returns {string | null} 命中的布局根；未命中返回 null
 */
function resolveExplicitRoot(root) {
  for (const candidate of listExplicitLayoutCandidates(root)) {
    if (hasNativesScope(candidate)) return candidate;
  }
  return null;
}

/**
 * 自动探测默认布局根
 * @param {string} appRoot 仓库根目录
 * @returns {{ root: string, source: string } | null} 探测结果
 */
function detectDefaultRoot(appRoot) {
  for (const relativePath of DEFAULT_ROOT_CANDIDATES) {
    const candidate = path.join(appRoot, relativePath);
    if (hasNativesScope(candidate)) {
      return { root: candidate, source: relativePath.split(path.sep).join('/') };
    }
  }
  return null;
}

/**
 * 列出布局根下残留的旧 npm 平台 leaf（不含无后缀的兼容别名）
 * @param {string} layoutRoot 布局根目录
 * @returns {string[]} 旧平台 leaf 目录名
 */
function listLegacyNpmLeaves(layoutRoot) {
  const scopeDir = path.join(layoutRoot, LEGACY_SCOPE);
  if (!existsSync(scopeDir)) return [];
  try {
    return readdirSync(scopeDir)
      .filter((name) => name.startsWith(LEGACY_LEAF_PREFIX))
      .sort();
  } catch {
    return [];
  }
}

/**
 * 解析 leaf 主文件名（去掉目录前缀）
 * @param {string} main leaf 清单中的 main 字段
 * @returns {string} 主文件名
 */
function leafAddonBasename(main) {
  const normalized = typeof main === 'string' ? main.replace(/\\/g, '/') : '';
  return normalized.split('/').pop() ?? '';
}

/**
 * 校验 leaf 主文件命名符合单一 addon 约定
 * @param {{ platform: string, main: string }} params 平台与 main 字段
 * @returns {{ ok: boolean, expected: string, actual: string, message: string }} 校验结果
 */
export function validateLeafAddonMain({ platform, main }) {
  const expected = `yuna_natives.${platform}.node`;
  const actual = leafAddonBasename(main);
  if (actual === expected) {
    return { ok: true, expected, actual, message: '' };
  }
  return {
    ok: false,
    expected,
    actual,
    message: `leaf 主文件 ${actual || '（缺失）'} 不符合单一 addon 约定 ${expected}`,
  };
}

/**
 * 获取当前运行平台标签
 * @returns {string} 平台标签
 */
function currentPlatform() {
  return `${process.platform}-${process.arch}`;
}

/**
 * 解析平台选择（all/current/具体标签，支持重复与逗号分隔）
 * @param {string[]} values 命令行平台参数
 * @param {boolean} check 是否 CI 门禁模式
 * @returns {string[]} 待校验平台列表
 */
function resolvePlatformSelection(values, check) {
  const rawValues = values.length > 0 ? values : [check ? 'all' : 'current'];
  const selected = [];
  for (const rawValue of rawValues) {
    const tokens = String(rawValue)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    for (const token of tokens) {
      if (token === 'all') selected.push(...NATIVE_PLATFORMS);
      else if (token === 'current') selected.push(currentPlatform());
      else if (NATIVE_PLATFORMS.includes(token)) selected.push(token);
      else {
        throw new Error(`未知平台: ${token}（可选 ${NATIVE_PLATFORMS.join('/')}/all/current）`);
      }
    }
  }
  return [...new Set(selected)];
}

/**
 * 校验单个平台的内置原生 leaf
 * @param {{ scopeDir: string, platform: string, jsVersion: string | null }} params 校验参数
 * @returns {Record<string, unknown>} 平台校验结果
 */
function validatePlatform({ scopeDir, platform, jsVersion }) {
  const messages = [];
  let status = 'pass';

  /** 记录失败并置为失败状态 */
  const fail = (message) => {
    status = 'fail';
    messages.push(message);
  };

  const jsEntry = path.join(scopeDir, NATIVES_NAME, 'native', 'index.js');
  const leafName = `${LEAF_PREFIX}${platform}`;
  const leafDir = path.join(scopeDir, leafName);
  const leafManifest = readJsonFile(path.join(leafDir, 'package.json'));
  const leafVersion = isNonEmptyString(leafManifest?.version) ? leafManifest.version.trim() : null;

  if (!jsVersion) fail('ide-natives/package.json 缺失或 version 无效');
  if (!existsSync(jsEntry)) fail('native/index.js 缺失');

  if (!leafManifest) {
    fail(`平台 leaf 缺失或 package.json 不可解析: ${leafName}`);
  } else if (!leafVersion) {
    fail(`${leafName}/package.json version 无效`);
  } else if (jsVersion && leafVersion !== jsVersion) {
    fail(
      `leaf 版本 ${leafVersion} 与 JS 版本 ${jsVersion} 不一致（leaf 必须与主包同版本；请升级平台 leaf 或等待上游发布）`,
    );
  }

  if (leafManifest && typeof leafManifest.main === 'string') {
    if (!existsSync(path.resolve(leafDir, leafManifest.main))) {
      fail(`leaf 入口不存在: ${leafManifest.main}`);
    }
    const addonCheck = validateLeafAddonMain({ platform, main: leafManifest.main });
    if (!addonCheck.ok) fail(addonCheck.message);
  } else if (leafManifest) {
    fail(`${leafName}/package.json 缺少 main`);
  }

  return {
    platform,
    status,
    jsVersion,
    expectedVersion: jsVersion,
    leafVersion,
    leafDir,
    messages,
  };
}

/**
 * 执行原生包矩阵校验
 * @param {{ root?: string, platforms?: string[], check?: boolean, appRoot?: string }} [options] 校验选项
 * @returns {Record<string, unknown>} 结构化校验报告
 */
export function validateNativesMatrix(options = {}) {
  const appRoot = options.appRoot ? path.resolve(options.appRoot) : APP_ROOT;
  const platforms = resolvePlatformSelection(options.platforms ?? [], options.check === true);
  const explicitRoot = options.root ? path.resolve(options.root) : null;
  const detection = explicitRoot
    ? { root: resolveExplicitRoot(explicitRoot), source: 'explicit' }
    : detectDefaultRoot(appRoot);
  const checkedRoots = explicitRoot
    ? listExplicitLayoutCandidates(explicitRoot)
    : DEFAULT_ROOT_CANDIDATES.map((relativePath) => path.join(appRoot, relativePath));

  if (!detection?.root) {
    const failure = `未找到 ${SCOPE}/${NATIVES_NAME} 根目录；已检查: ${checkedRoots.join(', ')}`;
    return {
      ok: false,
      root: null,
      rootSource: detection?.source ?? 'auto',
      scopeDir: null,
      checkedRoots,
      jsVersion: null,
      expectedVersion: null,
      expectedVersionSource: null,
      platforms: platforms.map((platform) => ({
        platform,
        status: 'fail',
        jsVersion: null,
        expectedVersion: null,
        leafVersion: null,
        leafDir: null,
        messages: [failure],
      })),
      warnings: [],
      failures: [failure],
    };
  }

  const scopeDir = path.join(detection.root, SCOPE);
  const jsManifest = readJsonFile(path.join(scopeDir, NATIVES_NAME, 'package.json'));
  const jsVersion = isNonEmptyString(jsManifest?.version) ? jsManifest.version.trim() : null;
  const expectedVersion = jsVersion;
  const expectedVersionSource = jsVersion ? `${SCOPE}/${NATIVES_NAME}` : null;
  const results = platforms.map((platform) => validatePlatform({ scopeDir, platform, jsVersion }));
  const warnings = [];
  const failures = [];
  for (const result of results) {
    for (const message of result.messages) {
      if (result.status === 'fail') failures.push(`${result.platform}: ${message}`);
      else warnings.push(`${result.platform}: ${message}`);
    }
  }

  // 旧 npm 平台 leaf 一律视为残留，兼容别名（无平台后缀）不在此列
  for (const legacyName of listLegacyNpmLeaves(detection.root)) {
    failures.push(`检测到 npm 平台 leaf 残留: ${LEGACY_SCOPE}/${legacyName}（应移除，运行时仅使用内置 ide-natives）`);
  }

  return {
    ok: failures.length === 0 && results.every((result) => result.status !== 'fail'),
    root: detection.root,
    rootSource: detection.source,
    scopeDir,
    checkedRoots,
    jsVersion,
    expectedVersion,
    expectedVersionSource,
    platforms: results,
    warnings,
    failures,
  };
}

/**
 * 渲染人类可读校验报告
 * @param {Record<string, unknown>} report 校验报告
 * @returns {string} 文本报告
 */
export function formatMatrixReport(report) {
  const lines = [];
  lines.push(`[natives-matrix] root: ${report.root ?? '未找到'}`);
  if (report.rootSource) lines.push(`[natives-matrix] root 来源: ${report.rootSource}`);
  lines.push(
    `[natives-matrix] JS 版本: ${report.jsVersion ?? '缺失'} / 期望: ${report.expectedVersion ?? '未知'}`,
  );
  for (const result of report.platforms) {
    lines.push(
      `  [${result.status}] ${result.platform} js=${result.jsVersion ?? '-'} leaf=${result.leafVersion ?? '-'}`,
    );
    for (const message of result.messages) lines.push(`      - ${message}`);
  }
  if (report.failures.length > 0) {
    lines.push('[natives-matrix] 失败:');
    for (const message of report.failures) lines.push(`  - ${message}`);
  }
  if (report.warnings.length > 0) {
    lines.push('[natives-matrix] 告警:');
    for (const message of report.warnings) lines.push(`  - ${message}`);
  }
  lines.push(report.ok ? '[natives-matrix] 通过' : '[natives-matrix] 未通过');
  return lines.join('\n');
}

/**
 * 解析命令行参数
 * @param {string[]} argv 命令行参数
 * @returns {{ root: string | null, platforms: string[], check: boolean, json: boolean, help: boolean }} 解析结果
 */
export function parseArgs(argv) {
  const options = { root: null, platforms: [], check: false, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const equalIndex = arg.indexOf('=');
    const flag = equalIndex >= 0 ? arg.slice(0, equalIndex) : arg;
    const inlineValue = equalIndex >= 0 ? arg.slice(equalIndex + 1) : null;

    if (flag === '--root') {
      const value = inlineValue ?? argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--root 需要目录参数');
      options.root = value;
      if (inlineValue === null) index += 1;
    } else if (flag === '--platform') {
      const value = inlineValue ?? argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--platform 需要平台参数');
      options.platforms.push(value);
      if (inlineValue === null) index += 1;
    } else if (arg === '--check') {
      options.check = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return options;
}

/**
 * 命令行入口
 * @param {string[]} [argv] 命令行参数
 * @param {{ stdout?: { write: (text: string) => void }, stderr?: { write: (text: string) => void } }} [io] 输出流
 * @returns {number} 退出码
 */
export function runCli(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    stderr.write(`[natives-matrix] ${error.message}\n`);
    return 2;
  }
  if (options.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }

  let report;
  try {
    report = validateNativesMatrix({
      root: options.root ?? undefined,
      platforms: options.platforms,
      check: options.check,
      appRoot: APP_ROOT,
    });
  } catch (error) {
    stderr.write(`[natives-matrix] ${error.message}\n`);
    return 2;
  }

  stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : `${formatMatrixReport(report)}\n`);
  return report.ok ? 0 : 1;
}

/** 当前模块是否由 node 直接执行 */
function isCliEntry() {
  if (!process.argv[1]) return false;
  return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

if (isCliEntry()) {
  process.exitCode = runCli();
}
