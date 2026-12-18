// info IDE 工具 worker 开发产物准备脚本：检测 build/ide/dist/ide-tool-worker.js 缺失或陈旧时按需重建。
// info 开发/调试启动链（dev、start、start:debug）统一调用，避免 read/glob 等工具因 worker 入口缺失不可用。
// info 用法：node scripts/prepare-ide-worker-artifacts.mjs [--force] [--optional]

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import artifacts from './ide-worker-artifacts-prepare.cjs';
import { resolveEngineVersion } from './lib/engine-version.mjs';

// info 仓库根目录
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// info 命令行开关
const force = process.argv.includes('--force');
const optional = process.argv.includes('--optional');
// info 本地 tsx CLI 路径（供 Rust 产物发布脚本使用）
const tsxCli = path.join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');

/** 执行子步骤，失败返回错误消息 */
function runStep(label, args) {
  console.log(`prepare-ide-worker-artifacts: ${label}`);
  const result = spawnSync(process.execPath, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.error) return `${label} 无法启动：${result.error.message}`;
  if (result.status !== 0) return `${label} 失败（退出码 ${String(result.status ?? result.signal)}）`;
  return undefined;
}

/** 输出检查问题列表 */
function printIssues(inspection) {
  for (const issue of inspection.issues) {
    console.log(`prepare-ide-worker-artifacts: [${issue.code}] ${issue.message}`);
  }
}

/** 主流程；返回退出码 */
function main() {
  let engineVersion;
  try {
    engineVersion = resolveEngineVersion(repoRoot);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (optional) {
      console.warn(`prepare-ide-worker-artifacts: 警告: ${message}，跳过 worker 产物准备`);
      return 0;
    }
    throw error;
  }
  const inspectReady = () => {
    artifacts.ensureIdeWorkerRuntimeDependencies(repoRoot);
    const fingerprint = artifacts.computeIdeWorkerFingerprint(
      repoRoot,
      engineVersion,
      process.platform,
      process.arch,
    );
    return {
      fingerprint,
      inspection: artifacts.inspectIdeWorkerArtifacts(repoRoot, engineVersion, fingerprint),
    };
  };
  const initial = inspectReady();
  const initialFingerprint = initial.fingerprint;
  if (initial.inspection.ready && !force) {
    console.log(`prepare-ide-worker-artifacts: IDE worker 产物已就绪（${engineVersion}）`);
    return 0;
  }
  printIssues(initial.inspection);

  let failure;
  const vendor = artifacts.readIdeWorkerVendorVersions(repoRoot);
  if (!vendor.internal || !vendor.alias || vendor.internal !== vendor.alias) {
    if (!existsSync(tsxCli)) {
      failure = `tsx CLI 缺失：${tsxCli}`;
    } else {
      failure = runStep('发布 Rust 内置原生包到 vendor', [
        tsxCli,
        path.join(repoRoot, 'scripts', 'ide-rust', 'build.ts'),
        '--ensure',
        '--profile',
        'release',
      ]);
    }
  }
  if (failure === undefined) {
    failure = runStep('打包 IDE 工具 worker', [path.join(repoRoot, 'scripts', 'bundle-ide-tool.mjs')]);
  }

  if (failure !== undefined) {
    if (optional) {
      console.warn(`prepare-ide-worker-artifacts: 警告: ${failure}，开发实例将在缺少 worker 产物的状态下启动`);
      return 0;
    }
    console.error(`prepare-ide-worker-artifacts: ${failure}`);
    return 1;
  }

  artifacts.ensureIdeWorkerRuntimeDependencies(repoRoot);
  const finalFingerprint = artifacts.computeIdeWorkerFingerprint(
    repoRoot,
    engineVersion,
    process.platform,
    process.arch,
  );
  artifacts.writeIdeWorkerArtifactsStamp(repoRoot, engineVersion, finalFingerprint, {
    platform: process.platform,
    arch: process.arch,
  });
  const finalInspection = artifacts.inspectIdeWorkerArtifacts(
    repoRoot,
    engineVersion,
    finalFingerprint,
  );
  if (!finalInspection.ready) {
    printIssues(finalInspection);
    if (optional) return 0;
    return 1;
  }
  console.log(`prepare-ide-worker-artifacts: IDE worker 产物准备完成（${engineVersion}）`);
  return 0;
}

try {
  process.exit(main());
} catch (error) {
  console.error(
    `prepare-ide-worker-artifacts: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(optional ? 0 : 1);
}
