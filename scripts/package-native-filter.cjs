/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * package-native-filter.cjs
 *
 * 打包期原生依赖平台过滤：只保留目标平台、架构与 libc 对应的包和预构建目录。
 */

const fs = require('node:fs');
const path = require('node:path');

// 运行时平台对应的通用目录命名
const PLATFORM_LAYOUT_ALIASES = {
  win32: ['win32', 'windows', 'win'],
  darwin: ['darwin', 'mac', 'macos'],
  linux: ['linux', 'linuxmusl', 'musl'],
};

// 原生包和预构建目录可能使用的全部平台命名
const ALL_PLATFORM_LAYOUT_TOKENS = [
  'win32',
  'windows',
  'win',
  'darwin',
  'mac',
  'macos',
  'linux',
  'linuxmusl',
  'musl',
  'android',
  'freebsd',
  'openbsd',
  'netbsd',
  'sunos',
  'aix',
  'openharmony',
];

// 原生包和预构建目录可能使用的架构命名
const ALL_ARCH_TOKENS = [
  'x64',
  'arm64',
  'ia32',
  'arm',
  'armv7l',
  'ppc64',
  's390x',
  'riscv64',
  'loong64',
  'universal',
  'wasm32',
];

/**
 * 判断 Node 包清单中的 os/cpu/libc 约束是否兼容目标环境。
 * @param {string[] | undefined} constraints 包清单约束数组
 * @param {string} value 当前目标值
 * @returns {boolean} 是否满足约束
 */
function matchesPackageConstraint(constraints, value) {
  if (!Array.isArray(constraints) || constraints.length === 0) return true;
  /** 允许值列表 */
  const allowed = constraints.filter((item) => typeof item === 'string' && !item.startsWith('!'));
  /** 拒绝值列表 */
  const denied = constraints
    .filter((item) => typeof item === 'string' && item.startsWith('!'))
    .map((item) => item.slice(1));
  if (denied.includes(value)) return false;
  return allowed.length === 0 || allowed.includes(value);
}

/**
 * 解析 Linux 目标应使用的 libc 分类；非 Linux 返回 undefined。
 * @param {string} platform 运行时平台
 * @returns {'glibc' | 'musl' | undefined} 目标 libc
 */
function resolveTargetLibc(platform) {
  if (platform !== 'linux') return undefined;
  if (process.platform !== 'linux') return 'glibc';
  try {
    /** 当前 Linux 运行时报告头 */
    const report = process.report?.getReport?.();
    return report && report.header && report.header.glibcVersionRuntime ? 'glibc' : 'musl';
  } catch {
    return 'glibc';
  }
}

/**
 * 判断包清单是否兼容目标平台、架构与 libc。
 * @param {{ os?: string[], cpu?: string[], libc?: string[] }} manifest 包清单
 * @param {{ platform: string, arch: string, libc?: string }} target 目标环境
 * @returns {boolean} 是否兼容
 */
function isPackageCompatible(manifest, target) {
  if (!manifest || typeof manifest !== 'object') return false;
  if (!matchesPackageConstraint(manifest.os, target.platform)) return false;
  if (!matchesPackageConstraint(manifest.cpu, target.arch)) return false;
  if (target.platform === 'linux' && target.libc) {
    if (!matchesPackageConstraint(manifest.libc, target.libc)) return false;
  }
  return true;
}

/**
 * 判断路径是否为可读取目录。
 * @param {string} targetPath 待检查路径
 * @returns {boolean} 是否为目录
 */
function isDirectory(targetPath) {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 读取包清单；缺失或损坏时返回 null。
 * @param {string} packageDir 包目录
 * @returns {Record<string, unknown> | null} 包清单
 */
function readPackageManifest(packageDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 递归收集当前平台不兼容的原生包名称。
 * @param {{ nodeModulesDir: string, platform: string, arch: string, libc?: string }} options 扫描参数
 * @returns {string[]} 不兼容包名称列表
 */
function collectIncompatiblePackageNames(options) {
  /** 已发现的真实包目录，避免 pnpm 链接重复扫描 */
  const seenPackageDirs = new Set();
  /** 不兼容包名称集合 */
  const incompatible = new Set();
  /** 目标 libc */
  const targetLibc = options.libc ?? resolveTargetLibc(options.platform);
  /** 目标环境 */
  const target = {
    platform: options.platform,
    arch: options.arch,
    ...(targetLibc ? { libc: targetLibc } : {}),
  };

  /**
   * 扫描一个包目录并继续检查其嵌套 node_modules。
   * @param {string} packageDir 包目录
   */
  const visitPackage = (packageDir) => {
    /** 真实包目录路径 */
    let realPackageDir;
    try {
      realPackageDir = fs.realpathSync.native(packageDir);
    } catch {
      return;
    }
    if (seenPackageDirs.has(realPackageDir)) return;
    seenPackageDirs.add(realPackageDir);

    /** 当前包清单 */
    const manifest = readPackageManifest(packageDir);
    if (manifest && typeof manifest.name === 'string' && manifest.name) {
      if (!isPackageCompatible(manifest, target)) {
        incompatible.add(manifest.name);
      }
    }

    /** 当前包的嵌套依赖目录 */
    const nestedNodeModules = path.join(packageDir, 'node_modules');
    if (isDirectory(nestedNodeModules)) {
      visitNodeModules(nestedNodeModules);
    }
  };

  /**
   * 扫描 node_modules 下的普通包、作用域包及其嵌套依赖。
   * @param {string} nodeModulesDir node_modules 目录
   */
  const visitNodeModules = (nodeModulesDir) => {
    if (!isDirectory(nodeModulesDir)) return;
    for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      /** 当前 node_modules 子项 */
      const fullPath = path.join(nodeModulesDir, entry.name);
      if (!isDirectory(fullPath)) continue;
      if (entry.name.startsWith('@')) {
        for (const scopedEntry of fs.readdirSync(fullPath, { withFileTypes: true })) {
          /** 作用域下包目录 */
          const scopedPath = path.join(fullPath, scopedEntry.name);
          if (isDirectory(scopedPath)) visitPackage(scopedPath);
        }
      } else {
        visitPackage(fullPath);
      }
    }
  };

  visitNodeModules(options.nodeModulesDir);
  return [...incompatible].sort();
}

/**
 * 获取目标平台的布局目录兼容别名。
 * @param {{ platform: string, libc?: string }} target 目标环境
 * @returns {string[]} 兼容平台目录别名
 */
function getTargetPlatformAliases(target) {
  if (target.platform === 'linux') {
    if (target.libc === 'musl') return ['linux', 'linuxmusl', 'musl'];
    return ['linux'];
  }
  return PLATFORM_LAYOUT_ALIASES[target.platform] ?? [target.platform];
}

/**
 * 生成多平台预构建目录的排除规则。
 * @param {{ platform: string, arch: string, libc?: string }} target 目标环境
 * @returns {string[]} 排除规则
 */
function buildNativeLayoutExcludePatterns(target) {
  /** 目标 libc */
  const targetLibc = target.libc ?? resolveTargetLibc(target.platform);
  /** 目标平台兼容别名 */
  const targetPlatformAliases = getTargetPlatformAliases({ ...target, ...(targetLibc ? { libc: targetLibc } : {}) });
  /** 非目标平台目录标记 */
  const excludedPlatformTokens = ALL_PLATFORM_LAYOUT_TOKENS.filter(
    (token) => !targetPlatformAliases.includes(token),
  );
  /** 排除规则集合 */
  const patterns = new Set();

  for (const token of excludedPlatformTokens) {
    patterns.add(`!**/node_modules/**/prebuilds/${token}-*/**`);
    patterns.add(`!**/node_modules/**/prebuilds/${token}_*/**`);
    patterns.add(`!**/node_modules/**/native/bin/${token}-*/**`);
    patterns.add(`!**/node_modules/**/bin/napi-v*/${token}/**`);
    patterns.add(`!**/node_modules/**/build/koffi/${token}_*/**`);
    patterns.add(`!**/node_modules/**/${token}-*/**`);
    patterns.add(`!**/node_modules/**/${token}_*/**`);
  }

  for (const token of targetPlatformAliases) {
    for (const arch of ALL_ARCH_TOKENS) {
      if (arch === target.arch) continue;
      patterns.add(`!**/node_modules/**/prebuilds/${token}-${arch}/**`);
      patterns.add(`!**/node_modules/**/prebuilds/${token}_${arch}/**`);
      patterns.add(`!**/node_modules/**/native/bin/${token}-${arch}/**`);
      patterns.add(`!**/node_modules/**/bin/napi-v*/${token}/${arch}/**`);
      patterns.add(`!**/node_modules/**/build/koffi/${token}_${arch}/**`);
      patterns.add(`!**/node_modules/**/${token}*-${arch}/**`);
      patterns.add(`!**/node_modules/**/${token}_${arch}/**`);
    }
  }

  return [...patterns].sort();
}

/**
 * 生成当前打包目标只需要保留的平台过滤规则。
 * @param {{ nodeModulesDir: string, platform: string, arch: string, libc?: string, additionalPackageNames?: string[] }} options 过滤参数
 * @returns {{ patterns: string[], incompatiblePackageNames: string[] }} 过滤规则与检测结果
 */
function buildNativeExcludePatterns(options) {
  /** 根据包清单检测出的不兼容包 */
  const detectedPackages = collectIncompatiblePackageNames(options);
  /** 追加的静态包名称 */
  const additionalPackages = Array.isArray(options.additionalPackageNames)
    ? options.additionalPackageNames
    : [];
  /** 全部需要排除的包名称 */
  const incompatiblePackageNames = [...new Set([...detectedPackages, ...additionalPackages])].sort();
  /** 包级排除规则 */
  const packagePatterns = incompatiblePackageNames.map(
    (packageName) => `!**/node_modules/${packageName}/**`,
  );
  /** 预构建目录排除规则 */
  const layoutPatterns = buildNativeLayoutExcludePatterns(options);
  return {
    patterns: [...new Set([...packagePatterns, ...layoutPatterns])].sort(),
    incompatiblePackageNames,
  };
}

module.exports = {
  matchesPackageConstraint,
  isPackageCompatible,
  resolveTargetLibc,
  collectIncompatiblePackageNames,
  buildNativeLayoutExcludePatterns,
  buildNativeExcludePatterns,
};