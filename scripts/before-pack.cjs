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
const { existsSync, copyFileSync, mkdirSync, readFileSync, realpathSync } = require('fs');
const { join } = require('path');
const { execFileSync } = require('child_process');
const { createRequire } = require('module');
const semver = require('semver');
const { verifyBundledBinaries, downloadForPlatform } = require('./download-binaries.js');
const { getEngineArch, buildAria2ExtraResources } = require('./package-target.cjs');
const { buildNativeExcludePatterns } = require('./package-native-filter.cjs');

/**
 * 校验内置团队专家目录完整性；缺失/不足阈值时自动从上游拉取补齐
 * （专家 md 不入库，打包前置兜底；失败中断打包）
 */
function ensureBuiltinTeamCatalog() {
  const scriptPath = join(__dirname, 'sync-builtin-team-repo.mjs');
  execFileSync(process.execPath, [scriptPath, '--ensure'], { stdio: 'inherit' });
}

/**
 * 准备文档服务 open-agent-docs（资料库-文档）：osa-server 启动时按「同目录」找它，
 * 所以必须和 osa-server 放在一起随包分发。
 * 缺失时按目标平台准备：macOS/Linux 下载官方产物并校验 SHA256，Windows 从固定 tag 源码编译；
 * 失败中断打包（打完了才发现缺文档服务，代价更高）。
 */
function ensureOpenAgentDocs(platform, arch) {
  const root = join(__dirname, '..');
  const platformKey = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : 'linux';
  const exeName = platformKey === 'win' ? 'open-agent-docs.exe' : 'open-agent-docs';
  const vendorBin = join(root, 'resources', 'vendor', 'open-agent-docs', `${platform}-${arch}`, exeName);
  if (!existsSync(vendorBin)) {
    console.log(`[before-pack] open-agent-docs 缺失（${platform}-${arch}），开始准备 …`);
    execFileSync(process.execPath, [join(__dirname, 'build-open-agent-docs.mjs'), '--platform', platformKey, '--arch', arch], {
      stdio: 'inherit',
    });
  }
  const destDir = join(root, 'resources', 'binaries', `${platform}-${arch}`, 'osa-server');
  mkdirSync(destDir, { recursive: true });
  copyFileSync(vendorBin, join(destDir, exeName));
  console.log(`[before-pack] ✅ open-agent-docs 已就位: ${join(destDir, exeName)}`);
}

// 所有支持的预构建平台包列表
// 添加新的预构建包时，在此数组中添加即可
const PACKAGES = [
  // @napi-rs/canvas 平台原生包
  '@napi-rs/canvas-android-arm64',
  '@napi-rs/canvas-darwin-arm64',
  '@napi-rs/canvas-darwin-x64',
  '@napi-rs/canvas-linux-arm-gnueabihf',
  '@napi-rs/canvas-linux-arm64-gnu',
  '@napi-rs/canvas-linux-arm64-musl',
  '@napi-rs/canvas-linux-riscv64-gnu',
  '@napi-rs/canvas-linux-x64-gnu',
  '@napi-rs/canvas-linux-x64-musl',
  '@napi-rs/canvas-win32-arm64-msvc',
  '@napi-rs/canvas-win32-x64-msvc',

  // @napi-rs/system-ocr 平台原生包
  '@napi-rs/system-ocr-darwin-arm64',
  '@napi-rs/system-ocr-darwin-x64',
  '@napi-rs/system-ocr-win32-arm64-msvc',
  '@napi-rs/system-ocr-win32-x64-msvc',

  // @img/sharp 平台原生包
  '@img/sharp-darwin-arm64',
  '@img/sharp-darwin-x64',
  '@img/sharp-libvips-darwin-arm64',
  '@img/sharp-libvips-darwin-x64',
  '@img/sharp-libvips-linux-arm',
  '@img/sharp-libvips-linux-arm64',
  '@img/sharp-libvips-linux-ppc64',
  '@img/sharp-libvips-linux-riscv64',
  '@img/sharp-libvips-linux-s390x',
  '@img/sharp-libvips-linux-x64',
  '@img/sharp-libvips-linuxmusl-arm64',
  '@img/sharp-libvips-linuxmusl-x64',
  '@img/sharp-linux-arm',
  '@img/sharp-linux-arm64',
  '@img/sharp-linux-ppc64',
  '@img/sharp-linux-riscv64',
  '@img/sharp-linux-s390x',
  '@img/sharp-linux-x64',
  '@img/sharp-linuxmusl-arm64',
  '@img/sharp-linuxmusl-x64',
  '@img/sharp-wasm32',
  '@img/sharp-win32-arm64',
  '@img/sharp-win32-ia32',
  '@img/sharp-win32-x64',

  // @lydell/node-pty 平台原生包
  '@lydell/node-pty-darwin-arm64',
  '@lydell/node-pty-darwin-x64',
  '@lydell/node-pty-linux-arm64',
  '@lydell/node-pty-linux-x64',
  '@lydell/node-pty-win32-arm64',
  '@lydell/node-pty-win32-x64',

  // @mariozechner/clipboard 平台原生包
  '@mariozechner/clipboard-darwin-arm64',
  '@mariozechner/clipboard-darwin-universal',
  '@mariozechner/clipboard-darwin-x64',
  '@mariozechner/clipboard-linux-arm64-gnu',
  '@mariozechner/clipboard-linux-arm64-musl',
  '@mariozechner/clipboard-linux-riscv64-gnu',
  '@mariozechner/clipboard-linux-x64-gnu',
  '@mariozechner/clipboard-linux-x64-musl',
  '@mariozechner/clipboard-win32-arm64-msvc',
  '@mariozechner/clipboard-win32-x64-msvc',

  // @reflink/reflink 平台原生包
  '@reflink/reflink-darwin-arm64',
  '@reflink/reflink-darwin-x64',
  '@reflink/reflink-linux-arm64-gnu',
  '@reflink/reflink-linux-arm64-musl',
  '@reflink/reflink-linux-x64-gnu',
  '@reflink/reflink-linux-x64-musl',
  '@reflink/reflink-win32-arm64-msvc',
  '@reflink/reflink-win32-x64-msvc',

  // @node-llama-cpp 平台原生包
  '@node-llama-cpp/linux-arm64',
  '@node-llama-cpp/linux-armv7l',
  '@node-llama-cpp/linux-x64',
  '@node-llama-cpp/linux-x64-cuda',
  '@node-llama-cpp/linux-x64-cuda-ext',
  '@node-llama-cpp/linux-x64-vulkan',
  '@node-llama-cpp/mac-arm64-metal',
  '@node-llama-cpp/mac-x64',
  '@node-llama-cpp/win-arm64',
  '@node-llama-cpp/win-x64',
  '@node-llama-cpp/win-x64-cuda',
  '@node-llama-cpp/win-x64-cuda-ext',
  '@node-llama-cpp/win-x64-vulkan',

  // @esbuild 平台原生包
  '@esbuild/aix-ppc64',
  '@esbuild/android-arm',
  '@esbuild/android-arm64',
  '@esbuild/android-x64',
  '@esbuild/darwin-arm64',
  '@esbuild/darwin-x64',
  '@esbuild/freebsd-arm64',
  '@esbuild/freebsd-x64',
  '@esbuild/linux-arm',
  '@esbuild/linux-arm64',
  '@esbuild/linux-ia32',
  '@esbuild/linux-loong64',
  '@esbuild/linux-mips64el',
  '@esbuild/linux-ppc64',
  '@esbuild/linux-riscv64',
  '@esbuild/linux-s390x',
  '@esbuild/linux-x64',
  '@esbuild/netbsd-arm64',
  '@esbuild/netbsd-x64',
  '@esbuild/openbsd-arm64',
  '@esbuild/openbsd-x64',
  '@esbuild/openharmony-arm64',
  '@esbuild/sunos-x64',
  '@esbuild/win32-arm64',
  '@esbuild/win32-ia32',
  '@esbuild/win32-x64',

  // @openai/codex 平台原生包
  '@openai/codex-darwin-arm64',
  '@openai/codex-darwin-x64',
  '@openai/codex-linux-arm64',
  '@openai/codex-linux-x64',
  '@openai/codex-win32-arm64',
  '@openai/codex-win32-x64',

  // sqlite-vec 平台原生包（无 scope）
  'sqlite-vec-darwin-arm64',
  'sqlite-vec-darwin-x64',
  'sqlite-vec-linux-arm64',
  'sqlite-vec-linux-x64',
  'sqlite-vec-windows-x64',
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
 * 使用词边界匹配避免子串误匹配（如 darwin 包含 win 子串）
 * 不同包使用不同的平台命名约定：
 *   - win32 平台同时匹配 "win32"、"windows"、"win" 三种命名约定
 *   - darwin 平台同时匹配 "darwin"、"mac" 两种命名约定
 */
function keepPackages(platform, arch) {
  const platformTokens = {
    win32: ['win32', 'windows', 'win'],
    darwin: ['darwin', 'mac'],
    linux: ['linux'],
  }[platform] || [platform];

  return PACKAGES.filter((p) => {
    // 检查架构匹配：架构名出现在包名末尾部分（-arm64, -x64 等）
    const archMatch = p.includes(`-${arch}`) || p.includes(`-${arch}-`);
    if (!archMatch) return false;

    // 检查平台匹配：使用词边界匹配（-或/前后）
    return platformTokens.some((t) => {
      return p.includes(`-${t}-`) || p.includes(`/${t}-`) || p.endsWith(`-${t}`);
    });
  });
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
 * 解析包的 package.json 清单（沿 require 解析路径逐级查找）
 */
function resolvePackageManifest(packageName, require_) {
  const paths = require_.resolve.paths(packageName) ?? [];
  for (const searchPath of paths) {
    const candidate = join(searchPath, ...packageName.split('/'), 'package.json');
    if (!existsSync(candidate)) continue;
    const manifestPath = realpathSync(candidate);
    return { manifest: JSON.parse(readFileSync(manifestPath, 'utf8')), manifestPath };
  }
  return null;
}

/**
 * 解析根 package.json 中 pnpm.overrides 的移除型规则（值为 "-"）
 * 支持两种选择器：全局 "dep": "-" 与父作用域 "parent[@range]>dep": "-"
 * 返回 { globalRemoved: Set<包名>, scopedRemoved: Array<{ name, range, dep }> }
 */
function buildOverrideRemovals(projectRoot) {
  const rootManifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
  const overrides = rootManifest.pnpm?.overrides ?? {};
  const globalRemoved = new Set();
  const scopedRemoved = [];

  for (const [selector, value] of Object.entries(overrides)) {
    // 仅处理移除型 override，替换型（指定新版本）不影响依赖存在性
    if (value !== '-') continue;
    const gtIndex = selector.indexOf('>');
    if (gtIndex === -1) {
      globalRemoved.add(selector);
      continue;
    }
    // 拆分父选择器为包名与版本范围（scoped 包名从第 1 个字符之后查找版本分隔符）
    const parentSpec = selector.slice(0, gtIndex);
    const dep = selector.slice(gtIndex + 1);
    const atIndex = parentSpec.indexOf('@', 1);
    const name = atIndex === -1 ? parentSpec : parentSpec.slice(0, atIndex);
    const range = atIndex === -1 ? '*' : parentSpec.slice(atIndex + 1);
    scopedRemoved.push({ name, range, dep });
  }

  return { globalRemoved, scopedRemoved };
}

/**
 * 判断父包对指定依赖的声明是否被 pnpm override 移除
 */
function isRemovedByOverride(removals, parentManifest, depName) {
  if (removals.globalRemoved.has(depName)) return true;
  return removals.scopedRemoved.some(
    (rule) =>
      rule.name === parentManifest.name &&
      rule.dep === depName &&
      satisfiesVersionRange(parentManifest.version, rule.range)
  );
}

/**
 * 校验包版本是否满足 override 选择器中的版本范围
 */
function satisfiesVersionRange(version, range) {
  if (!range || range === '*') return true;
  try {
    return semver.satisfies(version, range, { includePrerelease: true });
  } catch {
    return false;
  }
}

/**
 * 收集 DSH 运行时完整依赖闭包
 * 从 @yuan-platform/dsh-bridge 出发递归遍历 dependencies/optionalDependencies/peerDependencies，
 * 非可选 peer 缺失时直接报错（DSH 子进程运行时加载需要完整闭包）；
 * 被 pnpm override 移除的依赖（值为 "-"）不参与闭包遍历
 */
function collectDshRuntimePackageNames(projectRoot) {
  const rootRequire = createRequire(join(projectRoot, 'package.json'));
  const removals = buildOverrideRemovals(projectRoot);
  const packageNames = new Set();
  const requiredPeers = new Set();
  const visitedManifests = new Set();

  const visit = (packageName, require_, optional = false, parentManifest = null) => {
    // 父包对该依赖的声明已被 override 移除时跳过
    if (parentManifest && isRemovedByOverride(removals, parentManifest, packageName)) return;
    const resolved = resolvePackageManifest(packageName, require_);
    if (!resolved) {
      if (optional) return;
      throw new Error(`Missing DSH runtime package ${packageName}`);
    }

    packageNames.add(packageName);
    if (visitedManifests.has(resolved.manifestPath)) return;
    visitedManifests.add(resolved.manifestPath);

    const packageRequire = createRequire(resolved.manifestPath);
    for (const dependency of Object.keys(resolved.manifest.dependencies ?? {})) {
      visit(dependency, packageRequire, false, resolved.manifest);
    }
    for (const dependency of Object.keys(resolved.manifest.optionalDependencies ?? {})) {
      visit(dependency, packageRequire, true, resolved.manifest);
    }
    for (const peer of Object.keys(resolved.manifest.peerDependencies ?? {})) {
      const isOptionalPeer = resolved.manifest.peerDependenciesMeta?.[peer]?.optional;
      // 被 override 移除的 peer 视为不存在，不参与闭包与缺失校验
      if (isRemovedByOverride(removals, resolved.manifest, peer)) continue;
      if (isOptionalPeer) continue;
      requiredPeers.add(peer);
      // peer 已被 pnpm 实际安装（如 auto-install-peers）时纳入闭包遍历，确保其子依赖也被打包
      if (resolvePackageManifest(peer, packageRequire)) {
        visit(peer, packageRequire, false, resolved.manifest);
      }
    }
  };

  visit('@yuan-platform/dsh-bridge', rootRequire);

  // info pnpm peer 语义：required peer 由宿主提升（shamefully-hoist）或嵌套解析提供，
  // 不一定出现在 dependencies 闭包内（DSH 0.1.2-rc.1 新增 required peers 先例）；
  // 只要能实际解析到 manifest 即视为满足，仅真正无法解析时报错
  const missingPeers = [...requiredPeers]
    .filter((peer) => !packageNames.has(peer))
    .filter((peer) => resolvePackageManifest(peer, rootRequire) === null)
    .sort();
  if (missingPeers.length) {
    throw new Error(`Missing production DSH peer dependencies: ${missingPeers.join(', ')}`);
  }

  return [...packageNames].sort();
}
exports.collectDshRuntimePackageNames = collectDshRuntimePackageNames;

/**
 * 生成 DSH 依赖闭包的 asarUnpack 通配模式
 * 覆盖顶层 node_modules 与 pnpm 嵌套 node_modules 两种位置
 */
function buildDshAsarUnpackPatterns(projectRoot) {
  return collectDshRuntimePackageNames(projectRoot).flatMap((packageName) => [
    `node_modules/${packageName}/**`,
    `node_modules/**/node_modules/${packageName}/**`,
  ]);
}
exports.buildDshAsarUnpackPatterns = buildDshAsarUnpackPatterns;

/**
 * 默认导出：electron-builder beforePack hook
 */
function resolveArchName(archEnum) {
  const map = {
    [Arch.ia32]: 'ia32',
    [Arch.x64]: 'x64',
    [Arch.armv7l]: 'armv7l',
    [Arch.arm64]: 'arm64',
    [Arch.universal]: 'universal',
  };
  return map[archEnum] ?? 'x64';
}

function configureAria2Resources(context, platform, arch) {
  const engineArch = getEngineArch(platform, arch);
  const projectRoot = join(__dirname, '..');
  context.packager.config.extraResources = buildAria2ExtraResources(
    context.packager.config.extraResources,
    platform,
    arch,
    projectRoot,
  );
  console.log(`[before-pack] Aria2 engine: ${platform}-${engineArch}`);
}

exports.default = async function (context) {
  const arch = resolveArchName(context.arch);
  const platformName = context.packager.platform.name;
  const platform = PLATFORM_MAP[platformName];

  if (!platform) {
    console.warn(`[before-pack] ⚠️  未知平台: ${platformName}，跳过平台包过滤`);
    return;
  }

  console.log(`[before-pack] 目标平台: ${platform}-${arch}`);

  configureAria2Resources(context, platform, arch);

  // 1. 校验 bundled 二进制完整性；缺失时自动下载补齐
  try {
    verifyBundledBinaries(platform, arch);
    console.log('[before-pack] ✅ Bundled binaries verified');
  } catch (error) {
    console.warn('[before-pack] ⚠️  Bundled binaries 缺失，开始自动下载补齐 …');
    console.warn(`   原因: ${error.message.replace(/\n/g, '\n   ')}`);
    try {
      await downloadForPlatform(platform, arch);
      // 下载完成后二次校验，仍缺失则中断打包
      verifyBundledBinaries(platform, arch);
      console.log('[before-pack] ✅ 缺失的 bundled 二进制已自动下载并通过校验');
    } catch (downloadError) {
      console.error('[before-pack] ❌ bundled 二进制自动补齐失败:', downloadError.message);
      throw downloadError;
    }
  }

  // 2. 准备文档服务 open-agent-docs（缺失时按目标平台下载或源码构建）
  ensureOpenAgentDocs(platform, arch);

  // 3. 校验内置团队专家目录完整性（缺失时自动从上游拉取）
  ensureBuiltinTeamCatalog();

  // 4. 断言当前平台所需的包已安装
  assertPrebuiltPackages(platform, arch);

  // 5. 计算需要保留的包
  const currentKeepPackages = keepPackages(platform, arch);
  console.log(`[before-pack] 保留 ${currentKeepPackages.length}/${PACKAGES.length} 个平台包:`);
  for (const pkg of currentKeepPackages) {
    console.log(`  ✅ ${pkg}`);
  }

  // 6. 生成排除规则：静态已知包与依赖清单动态检测结果合并，覆盖新增的 DSH 原生包
  const excludePackages = PACKAGES.filter((p) => !currentKeepPackages.includes(p));
  // 使用 **/node_modules/ 前缀匹配任意深度的嵌套 node_modules
  // 例如部分依赖内部嵌套了全部平台变体作为 optionalDependencies
  const nativeFilter = buildNativeExcludePatterns({
    nodeModulesDir: join(__dirname, '..', 'node_modules'),
    platform,
    arch,
    additionalPackageNames: excludePackages,
  });
  const excludePatterns = nativeFilter.patterns;
  console.log(
    `[before-pack] 动态检测到 ${nativeFilter.incompatiblePackageNames.length} 个不兼容平台包`,
  );

  // 7. 将排除规则注入 electron-builder 配置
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

  // 8. 注入 DSH 运行时依赖闭包的 asarUnpack 规则
  // DSH 子进程需要从文件系统直接 require 完整依赖闭包，必须解包到 app.asar.unpacked
  const projectRoot = join(__dirname, '..');
  const configuredAsarUnpack = context.packager.config.asarUnpack;
  const dshAsarUnpack = buildDshAsarUnpackPatterns(projectRoot);
  context.packager.config.asarUnpack = [
    ...(Array.isArray(configuredAsarUnpack)
      ? configuredAsarUnpack
      : configuredAsarUnpack
        ? [configuredAsarUnpack]
        : []),
    ...dshAsarUnpack,
  ];
  console.log(`[before-pack] ✅ 已注入 ${dshAsarUnpack.length / 2} 个 DSH 运行时依赖包的 asarUnpack 规则`);

  console.log(`[before-pack] ✅ 已添加 ${excludePatterns.length} 条排除规则`);
};
