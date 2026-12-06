// Rust 工具链自动补齐：Windows 固定 rustup 工具链，Linux/macOS 固定 bazelisk
// 纯决策函数与真实安装分离，便于测试在不联网、不落盘的前提下校验补齐逻辑
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 固定的 Rust 通道，与 rust/ide/rust-toolchain.toml 保持一致。 */
export const PINNED_RUST_CHANNEL = 'nightly-2026-11-08';

/** 固定安装的 Rust 组件。 */
export const RUST_TOOLCHAIN_COMPONENTS = ['rustfmt', 'clippy'] as const;

/** 固定的 bazelisk 版本（Linux/macOS 使用）。 */
export const PINNED_BAZELISK_VERSION = 'v1.25.0';

/** 当前平台需要补齐的工具链。 */
export function resolveToolchainPlan(
  platform: NodeJS.Platform,
  hasRustup: boolean,
  hasBazelisk: boolean,
): { rustup: boolean; bazelisk: boolean; vsBuildTools: boolean } {
  // Windows 依赖 rustup 与 VS Build Tools，不安装 bazelisk
  if (platform === 'win32') {
    return { rustup: !hasRustup, bazelisk: false, vsBuildTools: true };
  }
  // 其余平台按需补齐 bazelisk
  return { rustup: false, bazelisk: !hasBazelisk, vsBuildTools: false };
}

/** 解析 rustup toolchain list 输出，返回已安装通道列表。 */
export function parseRustToolchains(listOutput: string): string[] {
  return listOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/)[0] ?? '')
    .filter(Boolean);
}

/** 判断 rustup 是否已安装指定通道（按通道前缀匹配，兼容主机三元组后缀）。 */
export function hasPinnedRustToolchain(
  listOutput: string,
  channel: string = PINNED_RUST_CHANNEL,
): boolean {
  return parseRustToolchains(listOutput).some((name) => name === channel || name.startsWith(`${channel}-`));
}

/** 工具链补齐动作。 */
export interface ToolchainProvisionDecision {
  /** 是否需要安装固定 Rust 通道。 */
  installRustToolchain: boolean;
  /** 是否需要下载 bazelisk。 */
  downloadBazelisk: boolean;
  /** 是否需要 VS C++ Build Tools。 */
  requireVsBuildTools: boolean;
}

/** 纯函数：根据探测结果决定补齐动作；缺少 rustup 时由调用方 fail-loud。 */
export function decideToolchainProvision(input: {
  platform: NodeJS.Platform;
  hasRustup: boolean;
  hasRustToolchain: boolean;
  hasBazelisk: boolean;
}): ToolchainProvisionDecision {
  // Windows 只补 rustup 固定通道，绝不安装 bazelisk
  if (input.platform === 'win32') {
    return {
      installRustToolchain: input.hasRustup && !input.hasRustToolchain,
      downloadBazelisk: false,
      requireVsBuildTools: true,
    };
  }
  // 其余平台只按需补 bazelisk（Rust 工具链由 Bazel 自带 hermetic 版本）
  return {
    installRustToolchain: false,
    downloadBazelisk: !input.hasBazelisk,
    requireVsBuildTools: false,
  };
}

/** 生成 bazelisk 发布资产名。 */
export function resolveBazeliskAsset(platform: NodeJS.Platform, arch: string): string {
  if (platform === 'darwin') {
    return arch === 'arm64' ? 'bazelisk-darwin-arm64' : 'bazelisk-darwin-amd64';
  }
  if (platform === 'linux') {
    return arch === 'arm64' ? 'bazelisk-linux-arm64' : 'bazelisk-linux-amd64';
  }
  if (platform === 'win32') {
    return arch === 'arm64' ? 'bazelisk-windows-arm64.exe' : 'bazelisk-windows-amd64.exe';
  }
  throw new Error(`不支持的 bazelisk 平台：${platform}-${arch}`);
}

/** 生成 bazelisk 下载地址。 */
export function resolveBazeliskDownloadUrl(
  version: string,
  platform: NodeJS.Platform,
  arch: string,
): string {
  return `https://github.com/bazelbuild/bazelisk/releases/download/${version}/${resolveBazeliskAsset(platform, arch)}`;
}

/** 项目内 bazelisk 缓存路径。 */
export function resolveBazeliskCachePath(root: string): string {
  return path.join(root, 'rust', 'ide', '.tools', process.platform === 'win32' ? 'bazelisk.exe' : 'bazelisk');
}

/** 查找 rustup 可执行文件。 */
function resolveRustupCommand(platform: NodeJS.Platform): string | null {
  const local = path.join(
    os.homedir(),
    '.cargo',
    'bin',
    platform === 'win32' ? 'rustup.exe' : 'rustup',
  );
  if (existsSync(local)) return local;
  const probe = spawnSync('rustup', ['--version'], { encoding: 'utf8' });
  return probe.status === 0 ? 'rustup' : null;
}

/** Windows：确保固定 rustup 通道及其组件已安装。 */
function ensureWindowsRust(): void {
  const rustup = resolveRustupCommand('win32');
  if (!rustup) {
    throw new Error(
      '未检测到 rustup，无法准备 Rust 工具链。请先安装 Rust：\n' +
        '  winget install Rustlang.Rustup\n' +
        '或访问 https://rustup.rs/ 安装后重新运行构建。',
    );
  }
  const list = spawnSync(rustup, ['toolchain', 'list'], { encoding: 'utf8' });
  if (list.status !== 0) {
    throw new Error(`rustup toolchain list 执行失败：${(list.stderr ?? '').trim() || '未知错误'}`);
  }
  if (hasPinnedRustToolchain(list.stdout ?? '')) return;

  const installArgs = [
    'toolchain',
    'install',
    PINNED_RUST_CHANNEL,
    ...RUST_TOOLCHAIN_COMPONENTS.flatMap((component) => ['--component', component]),
    '--profile',
    'minimal',
    '--no-self-update',
  ];
  const install = spawnSync(rustup, installArgs, { stdio: 'inherit' });
  if (install.status !== 0) {
    throw new Error(
      `安装固定 Rust 工具链失败。请手动执行：\n  ${rustup} ${installArgs.join(' ')}`,
    );
  }
  const recheck = spawnSync(rustup, ['toolchain', 'list'], { encoding: 'utf8' });
  if (!hasPinnedRustToolchain(recheck.stdout ?? '')) {
    throw new Error(`固定 Rust 工具链 ${PINNED_RUST_CHANNEL} 安装后仍未就绪，请检查 rustup 配置。`);
  }
}

/** 查找可用的 bazelisk（缓存优先，其次 PATH）。 */
function findBazelisk(root: string): string | null {
  const cached = resolveBazeliskCachePath(root);
  if (existsSync(cached)) return cached;
  const probe = spawnSync('bazelisk', ['version'], { encoding: 'utf8' });
  return probe.status === 0 ? 'bazelisk' : null;
}

/** Linux/macOS：确保项目缓存中存在固定版本 bazelisk。 */
function ensureBazelisk(root: string, platform: NodeJS.Platform, arch: string): string {
  const existing = findBazelisk(root);
  if (existing) return existing;

  const target = resolveBazeliskCachePath(root);
  const url = resolveBazeliskDownloadUrl(PINNED_BAZELISK_VERSION, platform, arch);
  mkdirSync(path.dirname(target), { recursive: true });

  const download = spawnSync('curl', ['-fsSL', url, '-o', target], { stdio: 'inherit' });
  if (download.error || download.status !== 0) {
    throw new Error(
      `下载 bazelisk 失败（${url}）。请确认网络可访问 GitHub，或手动执行：\n  curl -fsSL ${url} -o ${target}`,
    );
  }
  try {
    chmodSync(target, 0o755);
  } catch {
    // 权限位在部分文件系统上不可用，后续版本探测兜底
  }
  const probe = spawnSync(target, ['version'], { encoding: 'utf8' });
  if (probe.status !== 0) {
    throw new Error(
      `bazelisk 下载后无法执行（${target}）。请手动校验：\n  ${target} version`,
    );
  }
  return target;
}

/** 工具链补齐入参。 */
export interface EnsureToolchainInput {
  /** 仓库根目录。 */
  root: string;
  /** 目标平台，默认当前平台。 */
  platform?: NodeJS.Platform;
  /** 目标架构，默认当前架构。 */
  arch?: string;
}

/** 工具链补齐结果。 */
export interface EnsureToolchainResult {
  /** 实际可用的 bazelisk 命令（仅非 Windows）。 */
  bazelisk?: string;
}

/**
 * 确保当前构建后端所需工具链就绪：Windows 补固定 rustup，Linux/macOS 补固定 bazelisk。
 * 失败时抛出包含精确修复命令的错误，绝不静默降级。
 */
export function ensureToolchain(input: EnsureToolchainInput): EnsureToolchainResult {
  const platform = input.platform ?? process.platform;
  const arch = input.arch ?? process.arch;

  if (platform === 'win32') {
    ensureWindowsRust();
    return {};
  }
  if (platform === 'darwin' || platform === 'linux') {
    return { bazelisk: ensureBazelisk(input.root, platform, arch) };
  }
  throw new Error(`不支持的构建平台：${platform}（仅支持 win32 / darwin / linux）`);
}
