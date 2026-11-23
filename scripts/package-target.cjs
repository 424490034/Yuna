/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * package-target.cjs
 *
 * 打包目标解析与预检：一次只允许一个平台、一个架构。
 */

const { existsSync, statSync } = require('fs');
const { join } = require('path');

// 平台定义：包含 electron-builder 参数、运行时平台名与支持的架构
const PLATFORMS = {
  win: {
    key: 'win',
    label: 'Windows',
    platformId: 'win32',
    electronFlag: '--win',
    arches: ['x64', 'arm64', 'ia32'],
  },
  mac: {
    key: 'mac',
    label: 'macOS',
    platformId: 'darwin',
    electronFlag: '--mac',
    arches: ['x64', 'arm64'],
  },
  linux: {
    key: 'linux',
    label: 'Linux',
    platformId: 'linux',
    electronFlag: '--linux',
    arches: ['x64', 'arm64'],
  },
};

// 命令行平台参数到平台 key 的映射
const PLATFORM_FLAGS = {
  '--win': 'win',
  '--mac': 'mac',
  '--linux': 'linux',
};

// 命令行架构参数到架构名映射
const ARCH_FLAGS = {
  '--x64': 'x64',
  '--arm64': 'arm64',
  '--ia32': 'ia32',
};

// 宿主平台到平台 key 的映射
const HOST_PLATFORM_MAP = {
  win32: 'win',
  darwin: 'mac',
  linux: 'linux',
};

// 引擎架构映射：与 src/main/utils/aria2/configs/engine.ts 保持一致
const ENGINE_ARCH_MAP = {
  win32: { x64: 'x64', arm64: 'x64', ia32: 'ia32' },
  darwin: { x64: 'x64', arm64: 'arm64' },
  linux: { x64: 'x64', arm64: 'arm64' },
};

/**
 * 获取 electron-builder 目标架构参数
 * @param {string} arch 架构名
 * @returns {string} electron-builder 参数
 */
function toElectronArchFlag(arch) {
  return `--${arch}`;
}

/**
 * 获取打包目标的引擎架构目录
 * @param {string} platformId 运行时平台名
 * @param {string} arch 目标架构
 * @returns {string} 引擎架构目录
 */
function getEngineArch(platformId, arch) {
  return ENGINE_ARCH_MAP[platformId]?.[arch] ?? arch;
}

/**
 * 构建按目标平台收窄的 Aria2 extraResources
 * @param {Array<object|string>} extraResources 原 extraResources 配置
 * @param {string} platformId 运行时平台名
 * @param {string} arch 目标架构
 * @param {string} root 仓库根目录
 * @returns {Array<object|string>} 仅包含目标引擎的 extraResources
 */
function buildAria2ExtraResources(extraResources, platformId, arch, root) {
  const engineArch = getEngineArch(platformId, arch);
  const engineBin = platformId === 'win32' ? 'aria2c.exe' : 'aria2c';
  const sourceDir = join(root, 'assets', 'aria2', platformId, engineArch, 'engine');
  const sourceBin = join(sourceDir, engineBin);
  const sourceCaCert = join(root, 'assets', 'aria2', 'ca-bundle.crt');

  if (!existsSync(sourceBin)) {
    throw new Error(`缺少 Aria2 引擎: ${platformId}-${engineArch} (${sourceBin})`);
  }
  if (!existsSync(sourceCaCert)) {
    throw new Error(`缺少 Aria2 CA 证书链: ${sourceCaCert}`);
  }

  const entries = Array.isArray(extraResources) ? extraResources : extraResources ? [extraResources] : [];
  const withoutAria2 = entries.filter((entry) => {
    if (typeof entry === 'string') return !entry.includes('assets/aria2');
    const from = String(entry?.from ?? '').replace(/\\/g, '/');
    const to = String(entry?.to ?? '').replace(/\\/g, '/');
    return !from.includes('assets/aria2') && !to.includes('assets/aria2');
  });

  withoutAria2.push({
    from: sourceDir,
    to: `assets/aria2/${platformId}/${engineArch}/engine`,
  });
  withoutAria2.push({
    from: sourceCaCert,
    to: 'assets/aria2/ca-bundle.crt',
  });

  return withoutAria2;
}

/**
 * 解析打包平台与架构参数
 * @param {string[]} argv 命令行参数
 * @param {string} hostPlatform 宿主平台
 * @param {string} hostArch 宿主架构
 * @returns {{platformKey: string, platformId: string, label: string, arch: string, engineArch: string, electronArgs: string[]}} 打包目标
 */
function resolveTarget(argv, hostPlatform = process.platform, hostArch = process.arch) {
  const platformFlags = Object.keys(PLATFORM_FLAGS).filter((flag) => argv.includes(flag));
  if (platformFlags.length > 1) {
    throw new Error(`一次只能打包一个平台，收到: ${platformFlags.join(', ')}`);
  }

  const hostPlatformKey = HOST_PLATFORM_MAP[hostPlatform];
  if (!hostPlatformKey) {
    throw new Error(`不支持的宿主平台: ${hostPlatform}`);
  }

  const platformKey = platformFlags.length === 1 ? PLATFORM_FLAGS[platformFlags[0]] : hostPlatformKey;
  const target = PLATFORMS[platformKey];
  if (!target) {
    throw new Error(`不支持的打包平台: ${platformKey}`);
  }

  const archFlags = Object.keys(ARCH_FLAGS).filter((flag) => argv.includes(flag));
  if (archFlags.length > 1) {
    throw new Error(`一次只能指定一个架构，收到: ${archFlags.join(', ')}`);
  }

  const explicitArch = archFlags.length === 1 ? ARCH_FLAGS[archFlags[0]] : '';
  const defaultArch = platformKey === hostPlatformKey ? hostArch : 'x64';
  const arch = explicitArch || (target.arches.includes(defaultArch) ? defaultArch : 'x64');

  if (!target.arches.includes(arch)) {
    throw new Error(
      `${target.label} 不支持架构 ${arch}，可选: ${target.arches.join(', ')}`,
    );
  }

  return {
    platformKey,
    platformId: target.platformId,
    label: target.label,
    arch,
    engineArch: getEngineArch(target.platformId, arch),
    electronArgs: [target.electronFlag, toElectronArchFlag(arch)],
  };
}

/**
 * 获取目标平台的静态资源检查项
 * @param {{platformId: string, arch: string, engineArch: string}} target 打包目标
 * @param {string} root 仓库根目录
 * @returns {Array<{label: string, path: string, type: 'file'|'dir', hint: string}>} 检查项
 */
function getTargetResourceChecks(target, root) {
  const { platformId, arch, engineArch } = target;
  const engineBin = platformId === 'win32' ? 'aria2c.exe' : 'aria2c';
  const cliDir = platformId === 'win32' ? 'win32' : 'posix';

  /** @type {Array<{label: string, path: string, type: 'file'|'dir', hint: string}>} */
  const checks = [
    {
      label: 'Aria2 引擎',
      path: join(root, 'assets', 'aria2', platformId, engineArch, 'engine', engineBin),
      type: 'file',
      hint: `补齐 assets/aria2/${platformId}/${engineArch}/engine/${engineBin}`,
    },
    {
      label: 'Aria2 CA 证书链',
      path: join(root, 'assets', 'aria2', 'ca-bundle.crt'),
      type: 'file',
      hint: '补齐 assets/aria2/ca-bundle.crt',
    },
    {
      label: '基础二进制',
      path: join(root, 'resources', 'bin', `${platformId}-${arch}`),
      type: 'dir',
      hint: `执行 node scripts/download-binaries.js ${platformId} ${arch}`,
    },
    {
      label: '扩展二进制',
      path: join(root, 'resources', 'binaries', `${platformId}-${arch}`),
      type: 'dir',
      hint: `执行 node scripts/download-binaries.js ${platformId} ${arch}`,
    },
    {
      label: 'CLI 资源',
      path: join(root, 'resources', 'cli', cliDir),
      type: 'dir',
      hint: `补齐 resources/cli/${cliDir}`,
    },
  ];

  if (platformId === 'win32') {
    checks.push({
      label: 'Filee 资源',
      path: join(root, 'resources', 'filee', 'win32', arch),
      type: 'dir',
      hint: '执行 pnpm run prepare:filee',
    });
  }

  return checks;
}

/**
 * 执行静态资源预检
 * @param {{platformId: string, arch: string, engineArch: string}} target 打包目标
 * @param {string} root 仓库根目录
 * @returns {{ok: boolean, checks: Array<{label: string, path: string, type: string, hint: string, exists: boolean}>}} 预检结果
 */
function checkTargetResources(target, root) {
  const checks = getTargetResourceChecks(target, root).map((item) => {
    let exists = false;
    try {
      const stat = statSync(item.path);
      exists = item.type === 'file' ? stat.isFile() : stat.isDirectory();
    } catch {
      exists = false;
    }
    return { ...item, exists };
  });

  return { ok: checks.every((item) => item.exists), checks };
}

/**
 * 输出预检结果
 * @param {{platformId: string, arch: string}} target 打包目标
 * @param {ReturnType<typeof checkTargetResources>} result 预检结果
 */
function printPreflightResult(target, result) {
  console.log(`📋 打包预检: ${target.platformId}-${target.arch}`);
  console.log('========================================');

  for (const item of result.checks) {
    const mark = item.exists ? '✅' : '❌';
    console.log(`${mark} ${item.label}: ${item.path}`);
    if (!item.exists) {
      console.log(`   修复: ${item.hint}`);
    }
  }

  console.log('========================================');
}

module.exports = {
  PLATFORMS,
  PLATFORM_FLAGS,
  ARCH_FLAGS,
  resolveTarget,
  getEngineArch,
  buildAria2ExtraResources,
  getTargetResourceChecks,
  checkTargetResources,
  printPreflightResult,
};
