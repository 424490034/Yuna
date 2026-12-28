// Windows 发版入口：升级版本号 → 提交 package.json 并创建 tag → 生成发版文档 → 打包 exe → 构建增值模块 → 上传 GitHub Release。
//
// 用法：
//   pnpm run release:win
//   pnpm run release:win -- --version 0.1.0
//   pnpm run release:win -- --bump minor
//   pnpm run release:win -- --resume --skip-build [--overwrite]
//   pnpm run release:win -- --skip-rust
//
// 需要环境变量 GH_TOKEN 或 GITHUB_TOKEN（具备目标仓库 Contents 写权限）。
// 增值模块签名私钥路径（--skip-rust 时可省）：YUNA_SUPER_AGENT_KEY、YUNA_LOCAL_LLM_KEY。
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createGitHubReleaseClient } from './lib/github-release-client';
import {
  buildReleaseNotes,
  chooseGitHubRemote,
  expectedReleaseAssetNames,
  normalizeVersion,
  parseReleaseCommitLog,
  parseGitHubRepository,
  parseGitRemoteVerbose,
  parseReleaseArgs,
  parseBlockmapInstallerSize,
  parseLatestYmlInstallerInfo,
  releaseTagForVersion,
  replacePackageVersion,
  resolveGitHubToken,
  resolveNextVersion,
  selectPreviousReleaseTag,
  syncReleaseAssets,
  verifyReleaseArtifactCoherence,
  type GitHubRepository,
  type ReleaseCommit,
  type ReleaseFile,
} from './lib/release-win-core';
import {
  parseRustModuleManifest,
  planRustModuleZipFiles,
  rustModuleZipName,
  verifyRustModuleFiles,
} from './lib/rust-module-release-core';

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

// 本次发布生成的发版文档信息
interface ReleaseNotesResult {
  // 上一版本 tag；找不到时为 null
  previousTag: string | null;
  // 本次发布包含的改动提交
  commits: ReleaseCommit[];
  // 写入 GitHub Release 正文的 Markdown 文档
  body: string;
}

// 命令行帮助
const HELP_TEXT = [
  '用法: pnpm run release:win -- [选项]',
  '',
  '默认行为：升级补丁版本号 → 提交 package.json 并创建 tag → 打包 Windows x64 exe → 上传 GitHub Release。',
  '发版文档：自动汇总上一版本 tag 以来的全部改动，写入 GitHub Release 页面正文。',
  'release tag 固定为 v<版本号>；只推送 tag 到 GitHub 远端，分支不自动推送。',
  '产物校验：上传前自动校验 exe、latest.yml 与 blockmap 来自同一次构建，不一致直接终止发版。',
  '',
  '选项:',
  '  --version <x.y.z>           指定新版本（必须高于 package.json 当前版本）',
  '  --bump <patch|minor|major>  版本升级档位，默认 patch',
  '  --resume                    续跑：HEAD 已带 v<当前版本> tag 时跳过升级与提交，重新打包并上传',
  '  --skip-build                跳过打包，复用 release/build 下已有产物（仅与 --resume 一起使用）',
  '  --skip-rust                 跳过增值模块构建与上传（默认构建 superAgent 与 local-llm 模块）',
  '  --overwrite                 覆盖 release 上同名资产（默认冲突时报错）',
  '  --remote <name>             推送 tag 的 git remote；默认自动选择 GitHub 远端',
  '  --help, -h                  显示本帮助',
  '',
  '环境变量: GH_TOKEN 或 GITHUB_TOKEN（需要目标仓库 Contents 写权限）。',
  '  YUNA_SUPER_AGENT_KEY   Super Agent 模块 Ed25519 签名私钥 PEM 路径',
  '  YUNA_LOCAL_LLM_KEY     本地 LLM 模块 Ed25519 签名私钥 PEM 路径',
  '  YUNA_RUST_REPO         Rust 仓库路径，默认取同级 yuna-platform-rust 目录',
  '  YUNA_LOCAL_LLM_MODULE_VERSION  本地 LLM 模块版本，默认 0.1.0',
  '  YUNA_LOCAL_LLM_KEY_ID  本地 LLM 模块签名 keyId，默认 yuna-local-llm-release-win-20261220',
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

// 增值模块构建输入
interface RustModuleBuildInput {
  // Rust 仓库根目录
  rustRepo: string;
  // 主仓库根目录
  root: string;
  // Super Agent 模块签名私钥路径
  superAgentKey: string;
  // 本地 LLM 模块签名私钥路径
  localLlmKey: string;
  // 本地 LLM 模块版本
  localLlmVersion: string;
  // 本地 LLM 模块签名 keyId
  localLlmKeyId: string;
}

// 计算文件原始字节的 SHA-256 十六进制摘要
function readFileSha256(absolutePath: string): string {
  return createHash('sha256').update(readFileSync(absolutePath)).digest('hex');
}

// 流式计算文件 sha512 并输出 Base64，避免 GB 级安装包整读进内存
function hashFileSha512Base64(filePath: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha512');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', rejectHash);
    stream.on('end', () => resolveHash(hash.digest('base64')));
  });
}

// 发版产物同源校验：latest.yml 与 blockmap 必须与本次待上传的 exe 来自同一次构建
async function verifyReleaseArtifacts(input: {
  files: ReleaseFile[];
  log: (message: string) => void;
}): Promise<void> {
  const installer = input.files.find((file) => file.name.toLowerCase().endsWith('.exe'));
  const latestYml = input.files.find((file) => file.name === 'latest.yml');
  const blockmap = input.files.find((file) => file.name.toLowerCase().endsWith('.blockmap'));
  if (!installer || !latestYml || !blockmap) {
    throw new Error('发版产物校验失败：缺少 exe、latest.yml 或 blockmap，无法执行同源校验');
  }
  const installerSha512 = await hashFileSha512Base64(installer.path);
  verifyReleaseArtifactCoherence({
    installerName: installer.name,
    installerSize: statSync(installer.path).size,
    installerSha512,
    latestYmlRaw: readFileSync(latestYml.path, 'utf8'),
    blockmapRaw: readFileSync(blockmap.path, 'utf8'),
  });
  input.log(
    `发版产物校验一致：${installer.name} / latest.yml / ${blockmap.name} 来自同一次构建`,
  );
}

// 确保 open-agent-docs.exe 已就位；缺失时调用主仓库脚本从官方产物或源码准备
function ensureOpenAgentDocs(root: string): string {
  const oadPath = join(root, 'resources', 'vendor', 'open-agent-docs', 'win32-x64', 'open-agent-docs.exe');
  if (existsSync(oadPath)) {
    return oadPath;
  }
  console.log('[release] open-agent-docs 缺失，开始准备（首次可能较慢）...');
  const result = spawnSync(
    process.execPath,
    ['scripts/build-open-agent-docs.mjs', '--platform', 'win', '--arch', 'x64'],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`open-agent-docs 准备失败（退出码 ${result.status ?? 'unknown'}）`);
  }
  if (!existsSync(oadPath)) {
    throw new Error(`open-agent-docs 准备后仍缺失：${oadPath}`);
  }
  return oadPath;
}

// 构建并签名两个增值模块：superAgent 由其脚本完成 cargo 构建与签名，localModels 先 cargo 构建再用主仓库工具签名
function buildRustModules(input: RustModuleBuildInput): void {
  const { rustRepo, root } = input;
  if (!existsSync(rustRepo)) {
    throw new Error(`Rust 仓库不存在：${rustRepo}（可用 YUNA_RUST_REPO 指定路径）`);
  }

  console.log('[release] 构建 Super Agent 增值模块...');
  const oadPath = ensureOpenAgentDocs(root);
  const superAgentBuild = spawnSync(
    process.execPath,
    ['scripts/build-module.mjs', '--key', input.superAgentKey, '--oad', oadPath],
    { cwd: join(rustRepo, 'superAgent'), stdio: 'inherit' },
  );
  if (superAgentBuild.error) {
    throw superAgentBuild.error;
  }
  if (superAgentBuild.status !== 0) {
    throw new Error(`Super Agent 模块构建失败（退出码 ${superAgentBuild.status ?? 'unknown'}）`);
  }

  console.log('[release] 构建本地 LLM 引擎（cargo release）...');
  const cargo = spawnSync(
    'cargo',
    ['build', '--release', '-p', 'local-llm-server'],
    { cwd: join(rustRepo, 'localModels'), stdio: 'inherit', shell: process.platform === 'win32' },
  );
  if (cargo.error) {
    throw cargo.error;
  }
  if (cargo.status !== 0) {
    throw new Error(`本地 LLM 引擎构建失败（退出码 ${cargo.status ?? 'unknown'}）`);
  }
  const builtExe = join(rustRepo, 'localModels', 'target', 'release', 'yuna-local-llm.exe');
  if (!existsSync(builtExe)) {
    throw new Error(`未找到引擎构建产物：${builtExe}`);
  }
  const moduleBinDir = join(rustRepo, 'build', 'localModels', 'bin');
  mkdirSync(moduleBinDir, { recursive: true });
  copyFileSync(builtExe, join(moduleBinDir, 'yuna-local-llm.exe'));

  console.log('[release] 签名本地 LLM 模块...');
  const sign = spawnSync(
    process.execPath,
    [
      'scripts/local-llm/sign-module.mjs',
      '--module-dir', join(rustRepo, 'build', 'localModels'),
      '--module-id', 'dev.yuna.local-llm',
      '--module-version', input.localLlmVersion,
      '--platform', 'win32',
      '--arch', 'x64',
      '--entrypoint', 'bin/yuna-local-llm.exe',
      '--models-dir', 'models',
      '--logs-dir', 'logs',
      '--key-id', input.localLlmKeyId,
      '--private-key', input.localLlmKey,
    ],
    { cwd: root, stdio: 'inherit' },
  );
  if (sign.error) {
    throw sign.error;
  }
  if (sign.status !== 0) {
    throw new Error(`本地 LLM 模块签名失败（退出码 ${sign.status ?? 'unknown'}）`);
  }
}

// 增值模块 zip 收集输入
interface CollectRustModuleInput {
  // Rust 仓库根目录
  rustRepo: string;
  // zip 输出目录（主仓库 release/build）
  outputDir: string;
}

// 校验两个增值模块完整性，并把模块目录按签名清单范围压成 zip
function collectRustModuleZips(input: CollectRustModuleInput): ReleaseFile[] {
  const modules = [
    { dir: join(input.rustRepo, 'build', 'superAgent') },
    { dir: join(input.rustRepo, 'build', 'localModels') },
  ];
  const files: ReleaseFile[] = [];
  for (const module of modules) {
    const manifestPath = existsSync(join(module.dir, 'super-agent-module.json'))
      ? join(module.dir, 'super-agent-module.json')
      : join(module.dir, 'local-llm-module.json');
    if (!existsSync(manifestPath)) {
      throw new Error(`未找到模块清单：${module.dir}`);
    }
    const manifest = parseRustModuleManifest(JSON.parse(readFileSync(manifestPath, 'utf8')));
    const faults = verifyRustModuleFiles({
      manifest,
      moduleDir: module.dir,
      readFileHash: readFileSha256,
    });
    if (faults.length > 0) {
      throw new Error(`增值模块完整性校验失败（${manifest.moduleId}）：\n${faults.join('\n')}`);
    }
    const zipName = rustModuleZipName({
      moduleId: manifest.moduleId,
      moduleVersion: manifest.moduleVersion,
      platform: manifest.platform,
      arch: manifest.arch,
    });
    const zipPath = resolve(input.outputDir, zipName);
    const zipEntries = planRustModuleZipFiles(manifest);
    console.log(`[release] 打包增值模块 ${manifest.moduleId}@${manifest.moduleVersion} → ${zipName}`);
    const tar = spawnSync(
      'tar',
      ['-a', '-cf', zipPath, '-C', module.dir, ...zipEntries],
      { stdio: 'inherit', shell: process.platform === 'win32' },
    );
    if (tar.error) {
      throw tar.error;
    }
    if (tar.status !== 0) {
      throw new Error(`增值模块打包失败：${zipName}（退出码 ${tar.status ?? 'unknown'}）`);
    }
    files.push({ name: zipName, path: zipPath });
  }
  return files;
}

// 解析增值模块构建所需环境变量；未配置私钥路径时报错提示
function readRustModuleEnv(env: NodeJS.ProcessEnv): {
  rustRepo: string;
  superAgentKey: string;
  localLlmKey: string;
  localLlmVersion: string;
  localLlmKeyId: string;
} {
  const superAgentKey = (env.YUNA_SUPER_AGENT_KEY ?? '').trim();
  const localLlmKey = (env.YUNA_LOCAL_LLM_KEY ?? '').trim();
  if (!superAgentKey) {
    throw new Error('缺少增值模块签名私钥：请设置环境变量 YUNA_SUPER_AGENT_KEY（Super Agent 私钥 PEM 路径），或加 --skip-rust 跳过');
  }
  if (!localLlmKey) {
    throw new Error('缺少增值模块签名私钥：请设置环境变量 YUNA_LOCAL_LLM_KEY（本地 LLM 私钥 PEM 路径），或加 --skip-rust 跳过');
  }
  return {
    rustRepo: resolve(ROOT, (env.YUNA_RUST_REPO ?? '../yuna-platform-rust').trim()),
    superAgentKey,
    localLlmKey,
    localLlmVersion: (env.YUNA_LOCAL_LLM_MODULE_VERSION ?? '0.1.0').trim(),
    localLlmKeyId: (env.YUNA_LOCAL_LLM_KEY_ID ?? 'yuna-local-llm-release-win-20261220').trim(),
  };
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

// 读取当前发布相对上一版本包含的全部提交，并排除本次版本发布提交
function collectReleaseCommits(input: {
  root: string;
  previousTag: string | null;
  tag: string;
  excludeSha: string;
}): ReleaseCommit[] {
  const range = input.previousTag ? `${input.previousTag}..${input.tag}` : input.tag;
  const output = git(input.root, ['log', '--format=%H%x1f%s%x1e', range]);
  return parseReleaseCommitLog(output).filter((commit) => commit.sha !== input.excludeSha);
}

// 生成写入 GitHub Release 正文的发版文档，覆盖上一版本以来的全部改动
function createReleaseNotes(input: {
  root: string;
  packageInfo: PackageInfo;
  version: string;
  tag: string;
  headSha: string;
}): ReleaseNotesResult {
  const tags = git(input.root, ['tag', '--list'])
    .split(/\r?\n/)
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0);
  const previousTag = selectPreviousReleaseTag(tags, input.version);
  const commits = collectReleaseCommits({
    root: input.root,
    previousTag,
    tag: input.tag,
    excludeSha: input.headSha,
  });
  const body = buildReleaseNotes({
    tag: input.tag,
    previousTag,
    repository: input.packageInfo.repository,
    commits,
  });
  return { previousTag, commits, body };
}

// 主流程：参数解析 → 预检 → 版本提交 → 生成发版文档 → 打包 → 推送 tag → 上传 release 资产与发版文档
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

  const releaseNotes = createReleaseNotes({
    root: ROOT,
    packageInfo,
    version: prepared.version,
    tag: prepared.tag,
    headSha: prepared.headSha,
  });
  console.log(
    `[release] 发版文档：自 ${releaseNotes.previousTag ?? '上一版本'} 以来共 ${releaseNotes.commits.length} 项改动`,
  );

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

  await verifyReleaseArtifacts({ files, log: (message) => console.log(`[release] ${message}`) });

  if (!options.skipRust) {
    const rustEnv = readRustModuleEnv(process.env);
    buildRustModules({ root: ROOT, ...rustEnv });
    files.push(...collectRustModuleZips({ rustRepo: rustEnv.rustRepo, outputDir: packageInfo.outputDir }));
  } else {
    console.log('[release] 已跳过增值模块构建与上传');
  }

  // 保存当前发布提交对应的远端 tag，保证新建 release 时 tag 已指向本次提交
  console.log(`[release] 推送 tag ${prepared.tag} 到远端「${remoteName}」...`);
  git(ROOT, ['push', remoteName, `refs/tags/${prepared.tag}`]);

  const result = await syncReleaseAssets({
    api: client,
    tag: prepared.tag,
    targetCommitish: prepared.headSha,
    body: releaseNotes.body,
    files,
    overwrite: options.overwrite,
    log: (message) => console.log(`[release] ${message}`),
  });

  if (result.release.body.replace(/\r\n/g, '\n').trim() !== releaseNotes.body.trim()) {
    throw new Error('GitHub release 发版文档写入校验失败：远端正文与本次生成内容不一致');
  }

  console.log(`\n✅ GitHub release ${prepared.tag} 已就绪：${result.release.htmlUrl}`);
  console.log(`   上传资产：${result.uploaded.join('、')}`);
  if (result.removed.length > 0) {
    console.log(`   覆盖删除：${result.removed.join('、')}`);
  }
  console.log(
    `   发版文档：已写入 release 页面正文（自 ${releaseNotes.previousTag ?? '上一版本'} 以来 ${releaseNotes.commits.length} 项改动）`,
  );
  console.log('   tag 已推送至 GitHub 远端；分支与版本提交未自动推送，请按需自行 push。');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\n❌ 发版失败：${message}`);
  process.exitCode = 1;
});
