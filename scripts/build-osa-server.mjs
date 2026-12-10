#!/usr/bin/env node

/**
 * build-osa-server.mjs
 *
 * 构建 vendored OSA 服务端（rust/osa 独立工程）release 二进制，并复制到打包
 * extraResources 源目录（resources/binaries/<platformId>-<arch>/osa-server/）。
 *
 * 背景：osaServerHost 在生产环境按 `resourcesPath/binaries/osa-server/osa-server.exe`
 * 解析 osa-server；dev 靠 rust/osa/target/debug 兜底，打包必须显式产出并复制，
 * 否则安装包打开 Super Agent 窗口时后端起不来，/osa 反代全部失败、页面卡启动页。
 *
 * 用法：
 *   node scripts/build-osa-server.mjs                          # 当前平台与架构
 *   node scripts/build-osa-server.mjs --platform win --arch x64
 */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

/** 平台参数 → rust target triple / extraResources 目录名（与 package-target.cjs 的 platformId 一致） */
const PLATFORMS = {
  win: { platformId: 'win32', target: 'x86_64-pc-windows-msvc', exe: 'osa-server.exe' },
  mac: { platformId: 'darwin', target: null, exe: 'osa-server' },
  linux: { platformId: 'linux', target: null, exe: 'osa-server' },
};

function parseArgs() {
  const args = process.argv.slice(2);
  const read = (key) => {
    const idx = args.indexOf(key);
    return idx !== -1 ? args[idx + 1] : undefined;
  };
  const platformKey = read('--platform') ?? (process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux');
  const platform = PLATFORMS[platformKey];
  if (!platform) {
    console.error(`❌ 不认识的平台: ${platformKey}（可用 ${Object.keys(PLATFORMS).join('/')}）`);
    process.exit(1);
  }
  const arch = read('--arch') ?? process.arch;
  return { platformKey, platform, arch };
}

const { platform, arch, platformKey } = parseArgs();

// info cargo 解析顺序：CARGO env → PATH → 常见 rustup 安装位置（打包机 PATH 里未必有 cargo）
function resolveCargo() {
  if (process.env.CARGO) {
    return process.env.CARGO;
  }
  const probe = (exe) => {
    const lookup = process.platform === 'win32' ? 'where' : 'which';
    const found = spawnSync(lookup, [exe], { shell: process.platform === 'win32', encoding: 'utf8' });
    const first = (found.stdout || '').split(/\r?\n/).find((line) => line.trim());
    return found.status === 0 && first ? first.trim() : null;
  };
  const onPath = probe('cargo');
  if (onPath) {
    return onPath;
  }
  const home = process.env.USERPROFILE ?? process.env.HOME;
  const fallback = home ? join(home, '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo') : null;
  if (fallback && existsSync(fallback)) {
    console.log(`ℹ️  cargo 不在 PATH，使用 rustup 默认位置: ${fallback}`);
    return fallback;
  }
  return 'cargo';
}

const cargo = resolveCargo();
const workspace = join(ROOT, 'rust', 'osa');
const binName = platform.exe;
const cargoArgs = ['build', '--release', '--bin', 'osa-server'];
if (platform.target) {
  // info Windows 上直接构建本机 target；非默认 host triple 时需要显式 --target 与工具链
  cargoArgs.push('--target', platform.target);
}

console.log(`▶️  构建 osa-server（release, ${platformKey}-${arch}）...`);
const result = spawnSync(cargo, cargoArgs, {
  cwd: workspace,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (result.status !== 0) {
  console.error(`❌ cargo build --release 失败（退出码 ${result.status}）`);
  process.exit(result.status || 1);
}

// info 产物路径：rust/osa/target/release[/target]/osa-server(.exe)
const builtCandidates = platform.target
  ? [join(workspace, 'target', platform.target, 'release', binName)]
  : [join(workspace, 'target', 'release', binName)];
const built = builtCandidates.find((p) => existsSync(p));
if (!built) {
  console.error(`❌ 构建产物不存在: ${builtCandidates.join(' 或 ')}`);
  process.exit(1);
}

// info 打包源目录：extraResources 已有 resources/binaries/<platformId>-<arch>/ → binaries/ 映射
const destDir = join(ROOT, 'resources', 'binaries', `${platform.platformId}-${arch}`, 'osa-server');
mkdirSync(destDir, { recursive: true });
copyFileSync(built, join(destDir, binName));

const size = statSync(join(destDir, binName)).size;
console.log(`✅ osa-server 已就位: ${join(destDir, binName)}（${(size / 1024 / 1024).toFixed(1)} MB）`);

// info 文档服务 Open Agent Docs：osa-server 启动时按「和自己同目录」找 open-agent-docs（docs.rs find_bin），
// 所以和 osa-server 放一起就会随安装包分发。产物由 scripts/build-open-agent-docs.mjs 准备。
const oadName = platformKey === 'win' ? 'open-agent-docs.exe' : 'open-agent-docs';
const oadSrc = join(ROOT, 'resources', 'vendor', 'open-agent-docs', `${platform.platformId}-${arch}`, oadName);
if (!existsSync(oadSrc)) {
  // info 不存在就现场准备：macOS/Linux 下载官方产物，Windows 从固定 tag 源码编译
  console.log(`▶️  准备 open-agent-docs（${platformKey}-${arch}）...`);
  const prep = spawnSync(
    process.execPath,
    [join(ROOT, 'scripts', 'build-open-agent-docs.mjs'), '--platform', platformKey, '--arch', arch],
    { cwd: ROOT, stdio: 'inherit' },
  );
  if (prep.status !== 0) {
    console.error(`❌ open-agent-docs 准备失败（退出码 ${prep.status}），安装包会缺少文档功能`);
    process.exit(prep.status || 1);
  }
}
if (!existsSync(oadSrc)) {
  console.error(`❌ open-agent-docs 仍然不存在: ${oadSrc}`);
  process.exit(1);
}
copyFileSync(oadSrc, join(destDir, oadName));
const oadSize = statSync(join(destDir, oadName)).size;
console.log(`✅ open-agent-docs 已就位: ${join(destDir, oadName)}（${(oadSize / 1024 / 1024).toFixed(1)} MB）`);

