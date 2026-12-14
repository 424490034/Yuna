import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishArtifact } from './artifact';
import { buildBazelAddon, detectLinuxMusl } from './bazel';
import {
  computeBuildFingerprint,
  decideBuildReuse,
  readArtifactState,
  readCacheManifest,
  resolveCacheManifestPath,
  resolveVendorAddonPath,
  sha256File,
  writeCacheManifest,
  type CacheManifest,
} from './cache';
import { resolveBazelTarget, resolveBuildBackend } from './fingerprint';
import { ensureToolchain } from './toolchain';

/** 受支持的 Cargo 构建档位。 */
export type BuildProfile = 'local' | 'ci' | 'release';

/** 构建计划，描述构建后端、工作目录、调用命令与构建档位。 */
export interface BuildPlan {
  backend: 'cargo-napi' | 'bazel';
  profile: BuildProfile;
  cwd: string;
  command: string;
  args: string[];
  addonFileName: string;
}

/** 把输入归一化为合法构建档位，非法值返回 null。 */
function normalizeProfile(value: string | undefined): BuildProfile | null {
  return value === 'local' || value === 'ci' || value === 'release' ? value : null;
}

/** 解析默认构建档位：环境变量优先，回退 local。 */
export function resolveDefaultProfile(): BuildProfile {
  return normalizeProfile(process.env.YUNA_NATIVE_CARGO_PROFILE?.trim()) ?? 'local';
}

/** 解析 `--profile <local|ci|release>` 命令行参数，未指定时返回回退值。 */
export function parseProfileArg(argv: readonly string[], fallback: BuildProfile): BuildProfile {
  let profile = fallback;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    // 支持 `--profile ci` 形式
    if (arg === '--profile') {
      const value = argv[index + 1];
      const parsed = normalizeProfile(value);
      if (!parsed) {
        throw new Error(`非法 --profile 值：${value ?? '(缺失)'}，仅支持 local、ci 或 release`);
      }
      profile = parsed;
      index += 1;
      continue;
    }
    // 支持 `--profile=ci` 形式
    if (arg.startsWith('--profile=')) {
      const value = arg.slice('--profile='.length);
      const parsed = normalizeProfile(value);
      if (!parsed) {
        throw new Error(`非法 --profile 值：${value}，仅支持 local、ci 或 release`);
      }
      profile = parsed;
    }
  }
  return profile;
}

/** 构建命令行开关。 */
export interface BuildFlags {
  ensure: boolean;
  force: boolean;
}

/** 解析 --ensure / --force 开关。 */
export function parseBuildFlags(argv: readonly string[]): BuildFlags {
  return { ensure: argv.includes('--ensure'), force: argv.includes('--force') };
}

/** 读取 natives 包版本。 */
function readNativesVersion(root: string): string {
  const packageJsonPath = path.join(root, 'rust', 'ide', 'packages', 'natives', 'package.json');
  return (JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string }).version;
}

/** 缓存准备结果。 */
interface PreparedCache {
  fingerprint: string;
  manifestPath: string;
  reuse: boolean;
}

/** 计算当前指纹并判断缓存是否可复用。 */
function prepareCache(input: {
  root: string;
  platform: NodeJS.Platform;
  arch: string;
  profile: BuildProfile;
  version: string;
  force: boolean;
}): PreparedCache {
  const { root, platform, arch, profile, version, force } = input;
  // 采集输入并计算指纹
  const fingerprint = computeBuildFingerprint({ root, platform, arch, profile, version });
  const manifestPath = resolveCacheManifestPath({ root, platform, arch, profile });
  const manifest = readCacheManifest(manifestPath);
  const artifact = readArtifactState(resolveAddonPath(platform, arch, root));
  const decision = decideBuildReuse({
    force,
    manifest,
    expected: { fingerprint, profile, version },
    artifact,
  });
  return { fingerprint, manifestPath, reuse: decision.reuse };
}

/** 缓存命中但 vendor 缺失时，用现有 dist 产物重新发布。 */
function ensureVendorPublished(root: string, platform: NodeJS.Platform, arch: string): void {
  const vendorAddon = resolveVendorAddonPath(root, platform, arch);
  if (existsSync(vendorAddon)) return;
  console.log('构建缓存命中但 vendor 缺失，重新发布现有产物');
  publishArtifact({ root, platform, arch });
}

/** 构建与发布成功后原子写入缓存清单。 */
function recordCache(input: {
  root: string;
  platform: NodeJS.Platform;
  arch: string;
  profile: BuildProfile;
  version: string;
  fingerprint: string;
  manifestPath: string;
}): void {
  const addonPath = resolveAddonPath(input.platform, input.arch, input.root);
  if (!existsSync(addonPath)) {
    throw new Error(`构建完成后未找到 addon：${addonPath}`);
  }
  const manifest: CacheManifest = {
    fingerprint: input.fingerprint,
    profile: input.profile,
    version: input.version,
    addonSize: statSync(addonPath).size,
    addonSha256: sha256File(addonPath),
    createdAt: new Date().toISOString(),
  };
  writeCacheManifest(input.manifestPath, manifest);
  console.log(`构建缓存已写入：${input.manifestPath}`);
}

/** 当前平台构建命令；Windows 不经过 Bazel。 */
export function resolveBuildPlan(
  platform: NodeJS.Platform,
  arch: string,
  root: string,
  profile: BuildProfile = resolveDefaultProfile(),
): BuildPlan {
  // 按平台选择构建后端
  const backend = resolveBuildBackend(platform);
  // addon 统一使用 平台-架构 命名
  const addonFileName = `yuna_natives.${platform}-${arch}.node`;
  if (backend === 'cargo-napi') {
    return {
      backend,
      profile,
      cwd: path.join(root, 'rust', 'ide'),
      command: path.join(root, 'resources', 'binaries', `${platform}-${arch}`, 'bun.exe'),
      args: [path.join('rust', 'ide', 'packages', 'natives', 'scripts', 'build-bindings.ts')],
      addonFileName,
    };
  }
  return {
    backend,
    profile,
    cwd: path.join(root, 'rust', 'ide'),
    command: 'bazelisk',
    // Bazel 目标在 runBuild 中按运行时 libc 经 resolveBazelTarget 计算，此处不再声明
    args: [],
    addonFileName,
  };
}

/** 计算 addon 在 dist 内的安装目录。 */
function resolveAddonDir(root: string, platform: NodeJS.Platform, arch: string): string {
  return path.join(root, 'rust', 'ide', 'dist', `${platform}-${arch}`, '@yuna-platform', 'ide-natives', 'native');
}

/** 为已复制的 addon 写入版本 stamp 并复制类型声明。 */
function finalizeAddonInstall(root: string, addonDir: string, addonPath: string): void {
  // 读取包版本并写入 stamp
  const packageJsonPath = path.join(root, 'rust', 'ide', 'packages', 'natives', 'package.json');
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string };
  stampVersion(addonPath, packageJson.version);
  // 复制已生成的类型声明，保证 dist 包可直接加载
  const dtsSource = path.join(root, 'rust', 'ide', 'packages', 'natives', 'native', 'index.d.ts');
  if (existsSync(dtsSource)) {
    copyFileSync(dtsSource, path.join(addonDir, 'index.d.ts'));
  }
}

/** 把 napi 产物从包内 native 目录同步到 dist 安装目录，供后续发布与缓存记录使用。 */
function installNapiArtifact(plan: BuildPlan, root: string): void {
  const sourceAddon = path.join(root, 'rust', 'ide', 'packages', 'natives', 'native', plan.addonFileName);
  if (!existsSync(sourceAddon)) {
    throw new Error(`napi 构建结束但未找到产物 ${sourceAddon}`);
  }
  const addonDir = resolveAddonDir(root, process.platform, process.arch);
  mkdirSync(addonDir, { recursive: true });
  const addonPath = path.join(addonDir, plan.addonFileName);
  copyFileSync(sourceAddon, addonPath);
  finalizeAddonInstall(root, addonDir, addonPath);
}

/** 计算当前平台 addon 的安装路径。 */
export function resolveAddonPath(platform: NodeJS.Platform, arch: string, root: string): string {
  return path.join(resolveAddonDir(root, platform, arch), `yuna_natives.${platform}-${arch}.node`);
}

/** 把版本号写入 addon 预留的 stamp 槽位。 */
function stampVersion(addonPath: string, version: string): void {
  // 与 Rust 侧保持一致的 stamp magic 与槽位长度
  const magic = Buffer.from('YUNA_NATIVES_VERSION_STAMP:', 'utf8');
  const slotLength = 64;
  // 读取整个 addon 以便原位替换
  const data = readFileSync(addonPath);
  const index = data.indexOf(magic);
  if (index < 0) {
    throw new Error(`未在 ${addonPath} 找到版本 stamp 槽位`);
  }
  // 预留区除 magic 外全部清零后写入版本号
  const payload = Buffer.alloc(slotLength - magic.length, 0);
  const versionBytes = Buffer.from(version, 'utf8');
  if (versionBytes.length > payload.length) {
    throw new Error(`版本号 ${version} 超出 addon stamp 槽位`);
  }
  versionBytes.copy(payload, 0);
  data.set(payload, index + magic.length);
  writeFileSync(addonPath, data);
}

/** 计算子进程使用的 PATH，补齐 cargo 目录。 */
function resolveChildPath(): string {
  // cargo 通常安装在用户目录下，需显式加入 PATH
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
  const current = process.env.PATH ?? '';
  // 已包含 cargo 目录时保持原样
  const entries = current.split(path.delimiter).filter(Boolean);
  if (entries.some(entry => path.resolve(entry) === path.resolve(cargoBin))) {
    return current;
  }
  return [cargoBin, current].filter(Boolean).join(path.delimiter);
}

/** 生成与构建脚本一致的 Windows/x64 RUSTFLAGS。 */
function resolveRustFlags(platform: NodeJS.Platform, arch: string): string | undefined {
  const flags: string[] = [];
  // Windows 静态链接 CRT，避免依赖 VC++ 运行库
  if (platform === 'win32') {
    flags.push('-C', 'target-feature=+crt-static');
  }
  // x64 固定 ISA 下限，保证产物可复现
  if (arch === 'x64') {
    flags.push('-C', 'target-cpu=x86-64-v2', '-Z', 'tune-cpu=generic');
  }
  return flags.length > 0 ? flags.join(' ') : undefined;
}

/** 直接调用 cargo 构建的兜底路径，并把产物安装到 dist。 */
function runCargoBuild(plan: BuildPlan, root: string): void {
  // 优先使用用户目录下的 cargo，缺失时回退到 PATH
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin', 'cargo.exe');
  const cargo = existsSync(cargoBin) ? cargoBin : 'cargo';
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: resolveChildPath() };
  // 未显式指定时补齐 Rust 编译参数
  if (!env.RUSTFLAGS) {
    const rustFlags = resolveRustFlags(process.platform, process.arch);
    if (rustFlags) {
      env.RUSTFLAGS = rustFlags;
    }
  }
  // 本地构建保持静态 pcre2
  env.PCRE2_SYS_STATIC = env.PCRE2_SYS_STATIC ?? '1';
  const buildArgs = [
    'build',
    '--manifest-path',
    path.join(root, 'rust', 'ide', 'crates', 'natives', 'Cargo.toml'),
    '--profile',
    plan.profile,
  ];
  const result = spawnSync(cargo, buildArgs, { cwd: plan.cwd, stdio: 'inherit', env });
  if (result.status !== 0) {
    throw new Error(`cargo 构建失败，退出码 ${result.status}`);
  }
  // 定位 cdylib 产物并安装为 addon
  const builtDll = path.join(root, 'rust', 'ide', 'target', plan.profile, 'yuna_natives.dll');
  if (!existsSync(builtDll)) {
    throw new Error(`cargo 未生成预期产物 ${builtDll}`);
  }
  const addonDir = resolveAddonDir(root, process.platform, process.arch);
  mkdirSync(addonDir, { recursive: true });
  const addonPath = path.join(addonDir, plan.addonFileName);
  copyFileSync(builtDll, addonPath);
  finalizeAddonInstall(root, addonDir, addonPath);
  console.log(`cargo 构建完成：${addonPath}`);
}

/** 执行构建计划；命中缓存时跳过编译，否则按后端构建。 */
export function runBuild(root: string = process.cwd(), argv: readonly string[] = process.argv.slice(2)): void {
  const plan = resolveBuildPlan(process.platform, process.arch, root);
  // 命令行 --profile 覆盖环境变量默认档位
  plan.profile = parseProfileArg(argv, plan.profile);
  const flags = parseBuildFlags(argv);
  const version = readNativesVersion(root);
  const cache = prepareCache({
    root,
    platform: process.platform,
    arch: process.arch,
    profile: plan.profile,
    version,
    force: flags.force,
  });

  // 缓存有效时跳过编译；--ensure 与默认行为一致，命中后补齐 vendor
  if (cache.reuse) {
    console.log(`命中构建缓存（${plan.profile}），跳过编译`);
    ensureVendorPublished(root, process.platform, process.arch);
    return;
  }

  // 进入编译前确保工具链就绪：Windows 补固定 rustup，Linux/macOS 补固定 bazelisk
  const toolchain = ensureToolchain({ root, platform: process.platform, arch: process.arch });
  if (toolchain.bazelisk) plan.command = toolchain.bazelisk;

  // 非 Windows 平台通过 Bazel 构建并把 addon 安装到 dist
  if (plan.backend === 'bazel') {
    const target = resolveBazelTarget(process.platform, process.arch, detectLinuxMusl());
    const output = buildBazelAddon({ cwd: plan.cwd, target, bazelisk: plan.command });
    const addonDir = resolveAddonDir(root, process.platform, process.arch);
    mkdirSync(addonDir, { recursive: true });
    const addonPath = path.join(addonDir, plan.addonFileName);
    copyFileSync(path.resolve(plan.cwd, output), addonPath);
    finalizeAddonInstall(root, addonDir, addonPath);
    console.log(`bazel 构建完成：${addonPath}`);
  } else if (!existsSync(plan.command)) {
    // Windows 缺少 bun.exe 时走直接 cargo 兜底
    runCargoBuild(plan, root);
  } else {
    // 相对参数按仓库根解析为绝对路径，避免 cwd 与参数基准不一致
    const args = plan.args.map(arg => (path.isAbsolute(arg) ? arg : path.resolve(root, arg)));
    const result = spawnSync(plan.command, args, {
      cwd: plan.cwd,
      stdio: 'inherit',
      // 把构建档位透传给 build-bindings 内的 napi 调用
      env: { ...process.env, PATH: resolveChildPath(), YUNA_NATIVE_CARGO_PROFILE: plan.profile },
    });
    if (result.status !== 0) {
      throw new Error(`构建失败：${plan.command} 退出码 ${result.status}`);
    }
    // napi 只写入包内 native 目录，同步回 dist 后再统一发布
    installNapiArtifact(plan, root);
  }

  // 构建成功后统一发布产物并记录缓存清单
  publishArtifact({ root, platform: process.platform, arch: process.arch });
  recordCache({
    root,
    platform: process.platform,
    arch: process.arch,
    profile: plan.profile,
    version,
    fingerprint: cache.fingerprint,
    manifestPath: cache.manifestPath,
  });
}

// 仅在作为入口脚本直接运行时执行构建，供测试导入时保持无副作用
const isDirectRun = (process.argv[1] ?? '').replace(/\\/g, '/').endsWith('/scripts/ide-rust/build.ts');
if (isDirectRun) {
  runBuild(process.cwd());
}
