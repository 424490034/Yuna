/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * before-pack.cjs
 *
 * electron-builder beforePack hook.
 *
 * 功能：在 electron-builder 打包前，按当前平台+架构过滤原生预构建包，
 * 仅保留当前平台所需的包，排除其他平台的包以减小打包体积。
 * 同时校验所有 bundled 二进制文件已下载。
 *
 * 参考：Cherry Studio scripts/before-pack.js
 *
 * 工作原理：
 * 1. 定义所有支持的平台预构建包列表
 * 2. 根据当前打包平台+架构筛选需要保留的包
 * 3. 将非当前平台的包添加到 files 排除规则中
 * 4. 断言当前平台所需的包已安装
 * 5. 校验 bundled 二进制完整性
 */

const { Arch } = require('electron-builder');
const { existsSync } = require('fs');
const { join } = require('path');
const { verifyBundledBinaries } = require('./download-binaries.js');

// 所有支持的预构建平台包列表
// 添加新的预构建包时，在此数组中添加即可
const PACKAGES = [
  // Claude SDK 原生二进制包
  '@anthropic-ai/claude-agent-sdk-darwin-arm64',
  '@anthropic-ai/claude-agent-sdk-darwin-x64',
  '@anthropic-ai/claude-agent-sdk-linux-arm64',
  '@anthropic-ai/claude-agent-sdk-linux-arm64-musl',
  '@anthropic-ai/claude-agent-sdk-linux-x64',
  '@anthropic-ai/claude-agent-sdk-linux-x64-musl',
  '@anthropic-ai/claude-agent-sdk-win32-arm64',
  '@anthropic-ai/claude-agent-sdk-win32-x64',
];

// electron-builder 平台名到 Node.js 平台名的映射
const PLATFORM_MAP = {
  mac: 'darwin',
  windows: 'win32',
  linux: 'linux',
};

/**
 * 筛选当前平台+架构需要保留的包
 * 匹配规则：包名包含目标架构，且平台名匹配
 * 特殊处理：win32 平台同时匹配 "win32" 和 "windows" 两种命名约定
 */
function keepPackages(platform, arch) {
  const platformTokens = platform === 'win32' ? ['win32', 'windows'] : [platform];
  return PACKAGES.filter((p) => p.includes(arch) && platformTokens.some((t) => p.includes(t)));
}

/**
 * 断言当前平台所需的预构建包已安装
 * 排除 musl 变体（仅 musl 宿主机上安装，release 构建在 glibc 上）
 */
function assertPrebuiltPackages(platform, arch) {
  const nodeModulesDir = join(__dirname, '..', 'node_modules');
  const missingPackages = keepPackages(platform, arch)
    .filter((p) => !p.includes('musl'))
    .filter((p) => !existsSync(join(nodeModulesDir, p)));

  if (missingPackages.length > 0) {
    throw new Error(
      `[before-pack] 缺少 ${platform}-${arch} 的预构建包: ${missingPackages.join(', ')}\n` +
        `请执行 \`pnpm install\` 重新安装依赖。`
    );
  }
}

/**
 * 默认导出：electron-builder beforePack hook
 */
exports.default = async function (context) {
  const arch = context.arch === Arch.arm64 ? 'arm64' : 'x64';
  const platformName = context.packager.platform.name;
  const platform = PLATFORM_MAP[platformName];

  if (!platform) {
    console.warn(`[before-pack] ⚠️  未知平台: ${platformName}，跳过平台包过滤`);
    return;
  }

  console.log(`[before-pack] 目标平台: ${platform}-${arch}`);

  // 1. 校验 bundled 二进制完整性
  try {
    verifyBundledBinaries(platform, arch);
    console.log('[before-pack] ✅ Bundled binaries verified');
  } catch (error) {
    console.error('[before-pack] ❌ Bundled binaries verification failed:', error.message);
    throw error;
  }

  // 2. 断言当前平台所需的包已安装
  assertPrebuiltPackages(platform, arch);

  // 2. 计算需要保留的包
  const currentKeepPackages = keepPackages(platform, arch);
  console.log(`[before-pack] 保留 ${currentKeepPackages.length}/${PACKAGES.length} 个平台包:`);
  for (const pkg of currentKeepPackages) {
    console.log(`  ✅ ${pkg}`);
  }

  // 3. 生成排除规则：排除非当前平台的所有平台包
  const excludePackages = PACKAGES.filter((p) => !currentKeepPackages.includes(p));
  const excludePatterns = excludePackages.map((p) => `!node_modules/${p}/**`);

  // 4. 将排除规则注入 electron-builder 配置
  // 使用 context.packager.config 直接修改运行时的打包配置
  const files = context.packager.config.files;
  if (Array.isArray(files)) {
    // 如果 files 是纯字符串数组，直接添加排除规则
    const firstFile = files[0];
    if (typeof firstFile === 'string') {
      files.push(...excludePatterns);
    } else if (firstFile && typeof firstFile === 'object' && Array.isArray(firstFile.filter)) {
      // 如果 files 是对象数组（含 filter 字段），向 filter 添加排除规则
      firstFile.filter.push(...excludePatterns);
    } else {
      // 兜底：转换为对象格式
      files.unshift({ filter: ['**/*', ...excludePatterns] });
    }
  } else {
    // 没有 files 配置时，创建默认配置
    context.packager.config.files = [{ filter: ['**/*', ...excludePatterns] }];
  }

  console.log(`[before-pack] ✅ 已添加 ${excludePatterns.length} 条排除规则`);
};