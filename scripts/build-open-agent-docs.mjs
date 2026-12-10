#!/usr/bin/env node

/**
 * build-open-agent-docs.mjs
 *
 * 准备文档服务 Open Agent Docs（OAD）的可执行文件。
 *
 * 背景：资料库的「文档」分区要 osa-server 在**同目录**找到 `open-agent-docs` 程序
 * （见 rust/osa/crates/osa/src/docs.rs 的 find_bin）。上游只给 macOS / Linux 发官方产物，
 * Windows 从来没有二进制，所以这里：有官方产物就下载并校验 SHA256，没有就从固定 tag 的源码编译。
 *
 * 产物：resources/vendor/open-agent-docs/<platformId>-<arch>/open-agent-docs[.exe]
 * - build-osa-server.mjs 会把它复制进 resources/binaries/<platformId>-<arch>/osa-server/，随安装包分发
 * - dev 环境另外复制一份到 rust/osa/target/debug/，`npm run start:debug` 起的 osa-server 直接能用
 *
 * 版本必须和 rust/osa/crates/osa/Cargo.toml 里的 open-agent-docs 一致，升级时三处一起改：
 * Cargo.toml、这里、.gitignore 不受影响但 resources/vendor 要重新生成。
 *
 * 用法：
 *   node scripts/build-open-agent-docs.mjs                    # 当前平台与架构
 *   node scripts/build-open-agent-docs.mjs --platform win --arch x64 [--force]
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { get } from 'node:https';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

/** 与 rust/osa/crates/osa/Cargo.toml 的 open-agent-docs 保持一致 */
const OAD_VERSION = '0.4.0';
const RELEASES = `https://github.com/kadaliao/open-agent-artifacts/releases/download/v${OAD_VERSION}`;
const SOURCE_URL = `https://github.com/kadaliao/open-agent-artifacts/archive/refs/tags/v${OAD_VERSION}.tar.gz`;

/** 官方 Release 产物的 SHA256（同一 release 的 SHA256SUMS）；Windows 没有产物，不在表里 */
const OFFICIAL_SHA256 = {
  'aarch64-apple-darwin': '58811275775a25affd47562b119b0ceccd67066a7caddc1e86cb12daf65eb6cf',
  'x86_64-apple-darwin': 'cdbb988ef5eec7dc28128b4b237ede1b024ac8cf61ccfb0183aa2cc36c5faa2d',
  'aarch64-unknown-linux-gnu': '415c97604bd809802d1d65c6af97fe12bdc02a7bf6f500eab9b3c0e0b4ae3874',
  'x86_64-unknown-linux-gnu': '83d0a9e00068f2fa1b5850746734aa2f21901b114720501574dbe77f62e776a9',
};

const PLATFORMS = {
  win: { platformId: 'win32', triple: 'x86_64-pc-windows-msvc', exe: '.exe' },
  mac: { platformId: 'darwin', triple: null, exe: '' },
  linux: { platformId: 'linux', triple: null, exe: '' },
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
  const triple =
    platformKey === 'win'
      ? platform.triple
      : platformKey === 'mac'
        ? arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'
        : arch === 'arm64' ? 'aarch64-unknown-linux-gnu' : 'x86_64-unknown-linux-gnu';
  return { platformKey, platform, arch, triple, force: args.includes('--force') };
}

const { platformKey, platform, arch, triple, force } = parseArgs();
const exeName = `open-agent-docs${platform.exe}`;
const outDir = join(ROOT, 'resources', 'vendor', 'open-agent-docs', `${platform.platformId}-${arch}`);
const outBin = join(outDir, exeName);
const cacheDir = join(ROOT, 'resources', 'vendor', 'open-agent-docs', 'src');

if (existsSync(outBin) && !force) {
  console.log(`ℹ️  ${exeName} 已存在: ${outBin}（要重新生成加 --force）`);
  copyToDev();
  process.exit(0);
}

/** 下载到文件（跟随 GitHub 的重定向） */
function download(url, dest) {
  return new Promise((resolvePromise, reject) => {
    const req = get(url, { headers: { 'User-Agent': 'yuan-platform-build' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolvePromise(download(new URL(res.headers.location, url).toString(), dest));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`下载 ${url} 失败：HTTP ${res.statusCode}`));
        return;
      }
      pipeline(res, createWriteStream(dest)).then(resolvePromise, reject);
    });
    req.on('error', reject);
  });
}

function sha256(file) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    const rs = createReadStream(file);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolvePromise(hash.digest('hex')));
  });
}

function untar(archive, dest, strip = 0) {
  mkdirSync(dest, { recursive: true });
  const args = ['-xzf', archive, '-C', dest, ...(strip > 0 ? [`--strip-components=${strip}`] : [])];
  const r = spawnSync('tar', args, { stdio: 'inherit' });
  if (r.status !== 0) {
    throw new Error(`解压失败：${archive}`);
  }
}

function run(cmd, args, cwd) {
  console.log(`▶️  ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} 失败（退出码 ${r.status}）`);
  }
}

/** cargo 不在 PATH 时用 rustup 默认位置（和 build-osa-server.mjs 一致） */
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
  return fallback && existsSync(fallback) ? fallback : 'cargo';
}

async function buildFromSource() {
  const srcDir = join(cacheDir, `v${OAD_VERSION}`);
  if (!existsSync(join(srcDir, 'Cargo.toml'))) {
    console.log(`▶️  取源码 open-agent-artifacts v${OAD_VERSION}`);
    mkdirSync(cacheDir, { recursive: true });
    const archive = join(cacheDir, `v${OAD_VERSION}.tar.gz`);
    await download(SOURCE_URL, archive);
    // 归档里顶层是 <repo>-<version>/，直接剥掉
    untar(archive, srcDir, 1);
  }
  // 上游 CI 用 pnpm 8.7.5（本地 pnpm 10 读不了它的 lockfile），这里固定同一版本
  const pnpm = ['-y', 'pnpm@8.7.5'];
  run('npx', [...pnpm, 'install', '--frozen-lockfile', '--ignore-scripts'], srcDir);
  // 二进制把网页打进自己（crates/oad-server/build.rs 读 apps/web/dist），先编网页
  run('npx', [...pnpm, '--filter', '@open-agent-docs/web', 'build'], srcDir);
  run(resolveCargo(), ['build', '--release', '--locked', '-p', 'oad-bin'], srcDir);
  const built = join(srcDir, 'target', 'release', exeName);
  if (!existsSync(built)) {
    throw new Error(`编译产物不存在: ${built}`);
  }
  mkdirSync(outDir, { recursive: true });
  copyFileSync(built, outBin);
}

async function useOfficial() {
  const name = `open-agent-docs-v${OAD_VERSION}-${triple}.tar.gz`;
  const url = `${RELEASES}/${name}`;
  const want = OFFICIAL_SHA256[triple];
  console.log(`▶️  ${name}`);
  mkdirSync(cacheDir, { recursive: true });
  const archive = join(cacheDir, name);
  await download(url, archive);
  const got = await sha256(archive);
  if (got !== want) {
    throw new Error(`${name} 的 SHA256 对不上（${got} ≠ ${want}）`);
  }
  const unpack = join(cacheDir, `v${OAD_VERSION}-${triple}`);
  rmSync(unpack, { recursive: true, force: true });
  untar(archive, unpack);
  const bin = join(unpack, `open-agent-docs-v${OAD_VERSION}-${triple}`, 'open-agent-docs');
  if (!existsSync(bin)) {
    throw new Error(`解压后没有 open-agent-docs: ${bin}`);
  }
  mkdirSync(outDir, { recursive: true });
  copyFileSync(bin, outBin);
}

/** dev 的 osa-server 从 rust/osa/target/debug 起来，同目录放一份就能直接找到 */
function copyToDev() {
  const devDir = join(ROOT, 'rust', 'osa', 'target', 'debug');
  if (!existsSync(devDir)) {
    return;
  }
  copyFileSync(outBin, join(devDir, exeName));
  console.log(`✅ dev 已就位: ${join(devDir, exeName)}`);
}

try {
  if (OFFICIAL_SHA256[triple]) {
    await useOfficial();
  } else {
    console.log(`ℹ️  ${triple} 没有官方产物，从源码编译（首次会下载依赖并编译，比较久）`);
    await buildFromSource();
  }
  const size = statSync(outBin).size;
  console.log(`✅ ${exeName} 已就位: ${outBin}（${(size / 1024 / 1024).toFixed(1)} MB）`);
  copyToDev();
} catch (e) {
  console.error(`❌ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
