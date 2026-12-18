// CUA 原生产物统一准备脚本：检测缺失、摘要不一致或源码已更新的产物，按需执行原生构建并落位。
// 开发态由 dev / start:debug 启动前以 --optional 方式自动检查；打包流程仍由 package-timer.mjs 串行构建。
// 用法：node scripts/prepare-cua-artifacts.mjs [--arch x64|arm64] [--force] [--optional]
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import artifactsPrepare from './cua-artifacts-prepare.cjs';

// 脚本目录与仓库根
const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
// 非 Windows/macOS 平台没有 CUA 原生产物
if (process.platform !== 'win32' && process.platform !== 'darwin') {
  console.log('prepare-cua-artifacts: 非 Windows/macOS 平台，跳过 CUA 原生产物准备');
  process.exit(0);
}

// 解析命令行参数
const readArg = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
// 是否强制重建
const force = process.argv.includes('--force');
// 是否允许构建失败后继续启动（开发态降级）
const optional = process.argv.includes('--optional');
// 目标架构
const arch = readArg('--arch') ?? process.arch;
if (arch !== 'x64' && arch !== 'arm64') {
  throw new Error(`prepare-cua-artifacts: 不支持的架构 ${String(arch)}`);
}
// 平台 key 与产物根目录
const platformKey = artifactsPrepare.resolveArtifactPlatformKey(process.platform);
const outputRoot = join(repoRoot, 'resources', 'binaries', `${process.platform}-${arch}`);
// 解析依赖包目录
const requireFromRoot = createRequire(import.meta.url);
const packageDir = (specifier) => dirname(requireFromRoot.resolve(`${specifier}/package.json`));

// 参与产物新鲜度判定的原生源码与构建脚本
const sourcePaths = [
  join(repoRoot, 'native', 'shared-texture'),
  join(repoRoot, 'native', 'frame-forwarding'),
  join(repoRoot, 'native', 'cua-windows'),
  join(repoRoot, 'native', 'cua-macos', 'native'),
  join(scriptDir, 'build-cua-native.mjs'),
  join(scriptDir, 'build-cua-helpers.mjs'),
  join(scriptDir, 'cua-native-build-plan.cjs'),
  join(scriptDir, 'stage-cua-artifacts.mjs'),
  join(scriptDir, 'prepare-cua-artifacts.mjs'),
  join(scriptDir, 'cua-artifacts-prepare.cjs'),
  join(scriptDir, 'dsh-cua-mcp.mjs'),
  join(scriptDir, 'dsh-cua-mcp-main.mjs'),
  join(packageDir('@deepseek-ai/dsh-app-cast'), 'native'),
  join(packageDir('@deepseek-ai/dsh-cua-animations'), 'native'),
].filter((target) => existsSync(target));

// 计算源码最新修改时间
const sourceMtimeMs = artifactsPrepare.latestSourceMtimeMs(sourcePaths);
// 当前产物检查结果
let inspection = artifactsPrepare.inspectCuaArtifacts({
  root: outputRoot,
  platformKey,
  arch,
  sourceMtimeMs,
});

/** 按问题列表输出检测结果 */
const printIssues = (result) => {
  for (const issue of result.issues) {
    console.log(`prepare-cua-artifacts: [${issue.code}] ${issue.message}`);
  }
};

// 已就绪且不强制重建时直接复用
if (inspection.ready && !force) {
  if (!inspection.stamped) {
    artifactsPrepare.writeCuaArtifactStamp({ root: outputRoot, platformKey, arch, sourceMtimeMs });
  }
  console.log(`prepare-cua-artifacts: CUA 原生产物已就绪（${process.platform}-${arch}）`);
  process.exit(0);
}
printIssues(inspection);
if (force) {
  console.log('prepare-cua-artifacts: --force 强制重建 CUA 原生产物');
}
// 重建前移除旧时间戳，避免重建完成后的校验仍按旧 stamp 判定 source-changed
rmSync(join(outputRoot, artifactsPrepare.CUA_ARTIFACTS_STAMP_FILENAME), { force: true });

/** 串行执行构建命令并返回失败信息 */
const runBuildStep = (label, args) => {
  console.log(`prepare-cua-artifacts: ${label}`);
  const result = spawnSync(process.execPath, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) {
    return result.error.message;
  }
  if (result.status !== 0) {
    return `${label} 失败（退出码 ${String(result.status ?? result.signal)}）`;
  }
  return undefined;
};

// 串行执行原生构建与产物落位
const buildSteps = [
  ['共享纹理原生构建', [join(scriptDir, 'build-cua-native.mjs'), '--arch', arch]],
  ['平台 helper 构建', [join(scriptDir, 'build-cua-helpers.mjs'), '--arch', arch]],
  ['CUA 产物落位', [join(scriptDir, 'stage-cua-artifacts.mjs'), '--platform', platformKey, '--arch', arch]],
];
let failure;
for (const [label, args] of buildSteps) {
  failure = runBuildStep(label, args);
  if (failure !== undefined) {
    break;
  }
}

if (failure === undefined) {
  inspection = artifactsPrepare.inspectCuaArtifacts({
    root: outputRoot,
    platformKey,
    arch,
    sourceMtimeMs: artifactsPrepare.latestSourceMtimeMs(sourcePaths),
  });
  if (!inspection.ready) {
    failure = `构建完成后产物校验仍未通过：${inspection.issues.map((issue) => issue.message).join('; ')}`;
  }
}

if (failure !== undefined) {
  if (optional) {
    console.warn(
      `prepare-cua-artifacts: 警告: ${failure}。开发实例将以缺少 CUA 原生产物的降级状态启动`,
    );
    process.exit(0);
  }
  throw new Error(`prepare-cua-artifacts: ${failure}`);
}

artifactsPrepare.writeCuaArtifactStamp({
  root: outputRoot,
  platformKey,
  arch,
  sourceMtimeMs: artifactsPrepare.latestSourceMtimeMs(sourcePaths),
});
console.log(`prepare-cua-artifacts: CUA 原生产物准备完成（${process.platform}-${arch}）`);
