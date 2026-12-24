// Windows 发版入口：升级版本号 → 提交 package.json 并创建 tag → 打包 exe → 上传 GitHub Release。
//
// 用法：
//   pnpm run release:win
//   pnpm run release:win -- --version 0.1.0
//   pnpm run release:win -- --bump minor
//   pnpm run release:win -- --resume --skip-build [--overwrite]
//
// 需要环境变量 GH_TOKEN 或 GITHUB_TOKEN（具备目标仓库 Contents 写权限）。
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGitHubReleaseClient } from './lib/github-release-client';
import {
  chooseGitHubRemote,
  expectedReleaseAssetNames,
  normalizeVersion,
  parseGitHubRepository,
  parseGitRemoteVerbose,
  parseReleaseArgs,
  releaseTagForVersion,
  replacePackageVersion,
  resolveGitHubToken,
  resolveNextVersion,
  syncReleaseAssets,
  type GitHubRepository,
  type ReleaseFile,
} from './lib/release-win-core';

// 当前脚本所在目录与仓库根目录
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, '..');

// package.json 中发版依赖的最小字段
interface PackageManifest {
  name?: unknown;
  productName?: unknown;
  version?: unknown;
  repository?: unknown;
  build?: {
    productName?: unknown;
    directories?: { output?: unknown };
  };
}

// 从 package.json 解析出的发版信息
interface PackageInfo {
  raw: string;
  version: string;
  productName: string;
  repository: GitHubRepository;
  outputDir: string;
}

// 命令行帮助
const HELP_TEXT = [
  '用法: pnpm run release:win -- [选项]',
  '',
  '默认行为：升级补丁版本号 → 提交 package.json 并创建 tag → 打包 Windows x64 exe → 上传 GitHub Release。',
  'release tag 固定为 v<版本号>；只推送 tag 到 GitHub 远端，分支不自动推送。',
  '',
  '选项:',
  '  --version <x.y.z>           指定新版本（必须高于 package.json 当前版本）',
  '  --bump <patch|minor|major>  版本升级档位，默认 patch',
  '  --resume                    续跑：HEAD 已带 v<当前版本> tag 时跳过升级与提交，重新打包并上传',
  '  --skip-build                跳过打包，复用 release/build 下已有产物（仅与 --resume 一起使用）',
  '  --overwrite                 覆盖 release 上同名资产（默认冲突时报错）',
  '  --remote <name>             推送 tag 的 git remote；默认自动选择 GitHub 远端',
  '  --help, -h                  显示本帮助',
  '',
  '环境变量: GH_TOKEN 或 GITHUB_TOKEN（需要目标仓库 Contents 写权限）。',
].join('\n');

// 读取 package.json 中必填的非空字符串字段
function readRequiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`package.json 缺少有效的 ${label}`);
  }
  return value.trim();
}

// 读取 package.json 并解析发版所需字段
function readPackageInfo(root: string): PackageInfo {
  const raw = readFileSync(join(root, 'package.json'), 'utf8');
  let manifest: PackageManifest;
  try {
    manifest = JSON.parse(raw) as PackageManifest;
  } catch {
    throw new Error('package.json 不是合法 JSON');
  }
  const version = normalizeVersion(readRequiredString(manifest.version, 'version'));
  const productName = readRequiredString(
    manifest.build?.productName ?? manifest.productName ?? manifest.name,
    'productName',
  );
  const repository = parseGitHubRepository(manifest.repository);
  const configuredOutput = manifest.build?.directories?.output;
  const outputDir = resolve(
    root,
    typeof configuredOutput === 'string' && configuredOutput.trim().length > 0
      ? configuredOutput.trim()
      : 'release/build',
  );
  return { raw, version, productName, repository, outputDir };
}

// 执行命令并返回标准输出；非零退出时抛出包含 stderr 的错误
function runTextCommand(input: { command: string; args: string[]; cwd: string }): string {
  const result = spawnSync(input.command, input.args, {
    cwd: input.cwd,
    encoding: 'utf8',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const output = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim();
    throw new Error(
      `${input.command} ${input.args.join(' ')} 失败：${output || `退出码 ${result.status ?? 'unknown'}`}`,
    );
  }
  return typeof result.stdout === 'string' ? result.stdout : '';
}

// 执行 git 子命令
function git(root: string, args: string[]): string {
  return runTextCommand({ command: 'git', args, cwd: root });
}

// 读取 HEAD 提交 SHA
function readHeadCommit(root: string): string {
  return git(root, ['rev-parse', 'HEAD']).trim();
}

// 断言工作区干净，避免未提交改动被带入发版提交
function assertCleanWorktree(root: string): void {
  const status = git(root, ['status', '--porcelain']).trim();
  if (status.length > 0) {
    throw new Error(`发版前工作区必须干净，请先提交或清理以下改动：\n${status}`);
  }
}

// 判断本地 tag 是否已存在
function hasLocalTag(root: string, tag: string): boolean {
  const result = spawnSync('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}`], {
    cwd: root,
    encoding: 'utf8',
  });
  return result.status === 0;
}

// 查询远端是否已有同名 tag；预检阶段禁用终端凭据提示，避免无凭据时卡住
function remoteTagExists(input: { root: string; remote: string; tag: string }): boolean {
  const result = spawnSync(
    'git',
    ['ls-remote', '--tags', input.remote, `refs/tags/${input.tag}`],
    {
      cwd: input.root,
      encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const output = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim();
    throw new Error(
      `查询远端「${input.remote}」的 tag 失败：${output || `退出码 ${result.status ?? 'unknown'}`}`,
    );
  }
  return (result.stdout ?? '').trim().length > 0;
}

// 读取指向当前 HEAD 的本地 tag 列表
function readTagsAtHead(root: string): string[] {
  return git(root, ['tag', '--points-at', 'HEAD'])
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

// 选择推送 tag 的 GitHub 远端名称
function resolveRemoteName(input: {
  root: string;
  repository: GitHubRepository;
  hint: string | null;
}): string {
  const remotes = parseGitRemoteVerbose(git(input.root, ['remote', '-v']));
  return chooseGitHubRemote({
    remotes,
    repository: input.repository,
    hint: input.hint,
  });
}

// 调用现有脚本打包 Windows x64 exe；强制关闭 electron-builder 自动发布，由本脚本统一上传
function buildWindowsPackage(root: string): void {
  console.log('[release] 开始打包 Windows x64（耗时较长，请耐心等待）...');
  const result = spawnSync(
    process.execPath,
    ['scripts/package-timer.mjs', '--win', '--x64'],
    {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, PUBLISH: 'never' },
    },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`打包失败（退出码 ${result.status ?? 'unknown'}）`);
  }
}

// 校验并收集本次发布要上传的三个产物
function collectReleaseFiles(input: {
  outputDir: string;
  productName: string;
  version: string;
}): ReleaseFile[] {
  const files = expectedReleaseAssetNames({
    productName: input.productName,
    version: input.version,
  }).map((name) => ({ name, path: resolve(input.outputDir, name) }));
  for (const file of files) {
    let stats;
    try {
      stats = statSync(file.path);
    } catch {
      throw new Error(
        `缺少发布产物：${file.path}。请确认打包已成功，或检查 electron-builder 产物命名是否变化`,
      );
    }
    if (!stats.isFile()) {
      throw new Error(`发布产物不是普通文件：${file.path}`);
    }
  }
  return files;
}

// 计算本次发布版本并完成本地版本提交与 tag 创建
function prepareNewVersion(input: {
  root: string;
  packageInfo: PackageInfo;
  version: string;
}): { version: string; tag: string; headSha: string } {
  const version = input.version;
  const tag = releaseTagForVersion(version);
  if (hasLocalTag(input.root, tag)) {
    throw new Error(`本地已存在 tag ${tag}，不能重复创建；如需重试请使用 --resume`);
  }

  writeFileSync(join(input.root, 'package.json'), replacePackageVersion(input.packageInfo.raw, version));
  console.log(`[release] 版本 ${input.packageInfo.version} → ${version}`);
  git(input.root, ['add', '--', 'package.json']);
  git(input.root, ['commit', '-m', `chore(release): 发布 ${tag}`]);
  git(input.root, ['tag', tag]);
  console.log(`[release] 已提交版本变更并创建本地 tag ${tag}`);
  return { version, tag, headSha: readHeadCommit(input.root) };
}

// 校验续跑前提：当前 HEAD 必须带着当前 package.json 版本对应的 tag
function prepareResume(input: {
  root: string;
  packageInfo: PackageInfo;
}): { version: string; tag: string; headSha: string } {
  const version = input.packageInfo.version;
  const tag = releaseTagForVersion(version);
  if (!hasLocalTag(input.root, tag)) {
    throw new Error(`--resume 需要本地已存在 tag ${tag}；请先正常发版或切换到对应提交`);
  }
  const tagsAtHead = readTagsAtHead(input.root);
  if (!tagsAtHead.includes(tag)) {
    throw new Error(
      `--resume 要求 ${tag} 指向当前 HEAD；当前 HEAD 上的 tag：${tagsAtHead.join('、') || '无'}`,
    );
  }
  const headSha = readHeadCommit(input.root);
  console.log(`[release] 续跑 ${tag}（复用当前提交上的版本 tag）`);
  return { version, tag, headSha };
}

// 主流程：参数解析 → 预检 → 版本提交 → 打包 → 推送 tag → 上传 release 资产
async function main(): Promise<void> {
  const options = parseReleaseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP_TEXT);
    return;
  }
  if (process.platform !== 'win32') {
    throw new Error('release:win 仅支持在 Windows 上运行');
  }
  const token = resolveGitHubToken(process.env);
  const packageInfo = readPackageInfo(ROOT);
  const remoteName = resolveRemoteName({
    root: ROOT,
    repository: packageInfo.repository,
    hint: options.remote,
  });
  assertCleanWorktree(ROOT);

  const client = createGitHubReleaseClient({ token, repository: packageInfo.repository });
  await client.verifyAccess();

  let prepared: { version: string; tag: string; headSha: string };
  if (options.resume) {
    prepared = prepareResume({ root: ROOT, packageInfo });
  } else {
    const nextVersion = resolveNextVersion(packageInfo.version, {
      version: options.version,
      bump: options.bump,
    });
    const nextTag = releaseTagForVersion(nextVersion);
    const existingRelease = await client.getReleaseByTag(nextTag);
    if (existingRelease !== null) {
      throw new Error(
        `GitHub 已存在 release ${nextTag}（${existingRelease.htmlUrl}）；请提高版本号，或在对应 tag 的提交上使用 --resume`,
      );
    }
    if (remoteTagExists({ root: ROOT, remote: remoteName, tag: nextTag })) {
      throw new Error(
        `远端「${remoteName}」已存在 tag ${nextTag}；请提高版本号，或在对应 tag 的提交上使用 --resume`,
      );
    }
    prepared = prepareNewVersion({ root: ROOT, packageInfo, version: nextVersion });
  }

  if (!options.skipBuild) {
    buildWindowsPackage(ROOT);
  } else {
    console.log('[release] 已跳过打包，使用 release/build 下现有产物');
  }

  const files = collectReleaseFiles({
    outputDir: packageInfo.outputDir,
    productName: packageInfo.productName,
    version: prepared.version,
  });

  // 保存当前发布提交对应的远端 tag，保证新建 release 时 tag 已指向本次提交
  console.log(`[release] 推送 tag ${prepared.tag} 到远端「${remoteName}」...`);
  git(ROOT, ['push', remoteName, `refs/tags/${prepared.tag}`]);

  const result = await syncReleaseAssets({
    api: client,
    tag: prepared.tag,
    targetCommitish: prepared.headSha,
    files,
    overwrite: options.overwrite,
    log: (message) => console.log(`[release] ${message}`),
  });

  console.log(`\n✅ GitHub release ${prepared.tag} 已就绪：${result.release.htmlUrl}`);
  console.log(`   上传资产：${result.uploaded.join('、')}`);
  if (result.removed.length > 0) {
    console.log(`   覆盖删除：${result.removed.join('、')}`);
  }
  console.log('   tag 已推送至 GitHub 远端；分支与版本提交未自动推送，请按需自行 push。');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\n❌ 发版失败：${message}`);
  process.exitCode = 1;
});
