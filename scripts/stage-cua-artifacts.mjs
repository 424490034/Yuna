// CUA 平台产物落位脚本：把四类原生产物与 MCP 启动入口汇集到 resources/binaries/<platform>-<arch>/。
// 打包时由 package-timer.mjs 串行调用，产物随后经 extraResources 映射进安装包 resources/binaries/。
// 用法：node scripts/stage-cua-artifacts.mjs [--platform win|mac] [--arch x64|arm64]
import { cpSync, existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 仓库根目录
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// 依赖包定位器
const requireFromRoot = createRequire(import.meta.url);

// 平台参数映射（命令行 key → Node 平台名）
const PLATFORM_MAP = {
  win: 'win32',
  mac: 'darwin',
};

/** 读取命令行参数值 */
function readArg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

// 解析平台 key（未指定按当前宿主平台推断）
const explicitPlatform = readArg('--platform');
const platformKey = explicitPlatform ?? (process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : '');
// 目标 Node 平台名
const platformId = platformKey ? PLATFORM_MAP[platformKey] : undefined;
// 目标架构
const arch = readArg('--arch') ?? process.arch;

if (platformId !== 'win32' && platformId !== 'darwin') {
  console.log('stage-cua-artifacts: 非 Windows/macOS 平台，跳过 CUA 产物落位');
  process.exit(0);
}
if (arch !== 'x64' && arch !== 'arm64') {
  throw new Error(`stage-cua-artifacts: 不支持的架构 ${arch}`);
}

// 目标平台产物根目录（已被 .gitignore 忽略，仅打包前生成）
const outputDir = join(repoRoot, 'resources', 'binaries', `${platformId}-${arch}`);

/** 解析依赖包根目录 */
function resolvePackageRoot(packageName) {
  return dirname(requireFromRoot.resolve(`${packageName}/package.json`));
}

/** 复制目录到目标位置（先清理旧目录避免残留过期文件） */
function stageDirectory(label, source, destination) {
  if (!existsSync(source)) {
    throw new Error(
      `stage-cua-artifacts: 缺少 ${label} 产物目录 ${source}，请先在对应平台完成原生构建`,
    );
  }
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination, { recursive: true });
  console.log(`stage-cua-artifacts: 已落位 ${label} -> ${destination}`);
}

/** 目录是否同时具备全部必需文件 */
function hasRequiredFiles(directory, requiredFiles) {
  return requiredFiles.every((file) => existsSync(join(directory, file)));
}

/**
 * 解析平台 provider 产物源目录：优先使用本仓原生构建产物，缺失时回落到依赖包预编译产物。
 * 本仓产物存在但缺少必需文件时直接报错，避免把不完整产物打进安装包。
 */
function resolveProviderSource(label, localSource, packageSource, requiredFiles) {
  if (existsSync(localSource)) {
    if (!hasRequiredFiles(localSource, requiredFiles)) {
      throw new Error(
        `stage-cua-artifacts: 本仓 ${label} 产物不完整（${localSource}），请重新执行原生构建`,
      );
    }
    console.log(`stage-cua-artifacts: 使用本仓构建的 ${label} -> ${localSource}`);
    return localSource;
  }
  if (hasRequiredFiles(packageSource, requiredFiles)) {
    console.log(`stage-cua-artifacts: 回落依赖包预编译 ${label} -> ${packageSource}`);
    return packageSource;
  }
  throw new Error(
    `stage-cua-artifacts: 缺少 ${label} 产物（本仓 ${localSource} 与依赖包 ${packageSource} 均不可用）`,
  );
}

// 平台 provider 产物源目录（本仓构建优先，依赖包预编译回落）
const providerSource = platformId === 'win32'
  ? resolveProviderSource(
    'Windows provider helper',
    join(repoRoot, 'native', 'cua-windows', 'bin', `win-${arch}`),
    join(resolvePackageRoot('@deepseek-ai/dsh-cua-windows'), 'native', 'bin', `win-${arch}`),
    ['cua-helper.json', 'dsh-cua-windows.exe'],
  )
  : resolveProviderSource(
    'macOS provider helper',
    join(repoRoot, 'native', 'cua-macos', 'native', 'bin', `darwin-${arch}`),
    join(resolvePackageRoot('@deepseek-ai/dsh-cua-macos'), 'native', 'bin', `darwin-${arch}`),
    ['current.json'],
  );
// 平台 provider 产物目标目录
const providerDestination = join(outputDir, platformId === 'win32' ? 'cua-windows' : 'cua-macos');
stageDirectory('平台 provider helper', providerSource, providerDestination);

// 操作动画 helper 产物源目录
const animatorSource = join(
  resolvePackageRoot('@deepseek-ai/dsh-cua-animations'),
  'native',
  'bin',
  `${platformId}-${arch}`,
);
stageDirectory('操作动画 helper', animatorSource, join(outputDir, 'cua-animations'));

// 应用捕获 helper 产物源目录
const appCastSource = join(
  resolvePackageRoot('@deepseek-ai/dsh-app-cast'),
  'native',
  'bin',
  `${platformId}-${arch}`,
);
stageDirectory('应用捕获 helper', appCastSource, join(outputDir, 'cua-app-cast'));

// MCP 独立启动入口复制到平台产物目录（打包后位于 resources/binaries/dsh-cua-mcp.mjs）
mkdirSync(outputDir, { recursive: true });
copyFileSync(join(repoRoot, 'scripts', 'dsh-cua-mcp.mjs'), join(outputDir, 'dsh-cua-mcp.mjs'));
console.log(`stage-cua-artifacts: 已落位 CUA MCP 启动入口 -> ${join(outputDir, 'dsh-cua-mcp.mjs')}`);
console.log(`stage-cua-artifacts: 完成（${platformId}-${arch}）`);
