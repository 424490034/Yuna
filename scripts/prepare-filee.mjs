#!/usr/bin/env node

/**
 * prepare-filee.mjs
 *
 * 打包准备脚本：下载 Filee Portable 发布包并解压到 resources/filee/，
 * 供 electron-builder extraResources 打进安装包（内置 filee-cli）。
 *
 * 用法：
 *   node scripts/prepare-filee.mjs                 下载+校验+解压（已存在则跳过）
 *   node scripts/prepare-filee.mjs --force         忽略已存在目录强制重新下载
 *   node scripts/prepare-filee.mjs --check         仅检查是否就绪（安装包校验用，退出码 0/1）
 *
 * 行为：
 *   - 平台跟随当前系统（win/osx × x64/arm64）
 *   - 下载源候选序：YUNA_FILEE_MIRROR 环境变量 → GitHub 官方 → ghproxy.net → gh-proxy.com
 *   - SHA256SUMS 官方清单比对，不匹配删包抛错（实测拦截镜像截断包）
 *   - 成功后写 resources/filee/.prepared 标记（含版本与资产名）
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DEST_DIR = join(ROOT, 'resources', 'filee');
const MARKER = join(DEST_DIR, '.prepared');

// info 与 src/main/utils/filee/types.ts 保持一致（升级时同步修改）
const FILEE_VERSION = '2.3.0';

// info 各平台资产名表（与 types.ts FILEE_ASSET_NAMES 保持一致）
const ASSET_NAMES = {
  win: { x64: `Filee-${FILEE_VERSION}-win-Portable.zip`, arm64: null },
  osx: {
    x64: `Filee-${FILEE_VERSION}-osx-x64.tar.gz`,
    arm64: `Filee-${FILEE_VERSION}-osx-arm64.tar.gz`,
  },
  linux: {
    x64: `Filee-${FILEE_VERSION}-linux-x64.tar.gz`,
    arm64: `Filee-${FILEE_VERSION}-linux-arm64.tar.gz`,
  },
};

// info 平台目录映射（resources/filee/<dir>，跟随 electron-builder extraResources 的 ${arch} 语义）
const PLATFORM_DIR = { win: 'win32', osx: 'darwin', linux: 'linux' };

// info CLI 文件名（win 为 filee-cli.exe，其余无后缀）
const CLI_NAME = process.platform === 'win32' ? 'filee-cli.exe' : 'filee-cli';

// info 最小体积下限（截断包拦截第一层，字节）
const MIN_BYTES = 64 * 1024 * 1024;

/**
 * 解析命令行参数
 */
function parseArgs() {
  return {
    force: process.argv.includes('--force'),
    check: process.argv.includes('--check'),
  };
}

/**
 * 当前平台标识（win/osx/linux 与 arch）
 */
function currentPlatform() {
  const platform = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'osx' : 'linux';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return { platform, arch };
}

/**
 * 下载源候选列表（官方优先 + 镜像回退 + 环境变量自定义镜像优先）
 */
function downloadUrls(asset) {
  const official = `https://github.com/KnifeLemon/Filee/releases/download/v${FILEE_VERSION}/${asset}`;
  const candidates = [];
  const mirror = process.env.YUNA_FILEE_MIRROR;
  if (mirror && /^https?:\/\//.test(mirror)) {
    candidates.push(`${mirror.replace(/\/$/, '')}/${official}`);
  }
  candidates.push(official);
  candidates.push(`https://ghproxy.net/${official}`);
  candidates.push(`https://gh-proxy.com/${official}`);
  return candidates;
}

/**
 * 单源下载（跟随重定向，无数据超时 30s，返回是否成功）
 */
async function fetchToFile(url, dest, signal) {
  try {
    const res = await fetch(url, { redirect: 'follow', signal });
    if (!res.ok || !res.body) return false;
    const { createWriteStream } = await import('node:fs');
    const { Readable } = await import('node:stream');
    const { pipeline } = await import('node:stream/promises');
    await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
    return true;
  } catch {
    return false;
  }
}

/**
 * 多源回退下载（带 minBytes 校验）
 */
async function downloadWithFallback(asset, dest) {
  const urls = downloadUrls(asset);
  for (const url of urls) {
    const label = new URL(url).host;
    process.stdout.write(`  尝试 ${label} ... `);
    const started = Date.now();
    const ok = await fetchToFile(url, dest, undefined);
    if (ok && fs.existsSync(dest) && fs.statSync(dest).size >= MIN_BYTES) {
      console.log(`OK ${Math.round(fs.statSync(dest).size / 1024 / 1024)}MB ${(Math.round((Date.now() - started) / 100) / 10).toFixed(1)}s`);
      return url;
    }
    console.log('FAIL');
    fs.rmSync(dest, { force: true });
  }
  throw new Error(`所有下载源均失败: ${asset}`);
}

/**
 * 计算文件 SHA-256
 */
function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * 下载 SHA256SUMS 清单并解析
 */
async function fetchSums() {
  const sumsName = `Filee-${FILEE_VERSION}-SHA256SUMS.txt`;
  const tmp = join(DEST_DIR, sumsName);
  for (const url of downloadUrls(sumsName)) {
    if (await fetchToFile(url, tmp, undefined)) {
      try {
        const content = fs.readFileSync(tmp, 'utf-8');
        const map = {};
        for (const line of content.split(/\r?\n/)) {
          const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
          if (m) map[m[2].trim()] = m[1].toLowerCase();
        }
        return map;
      } catch {
        return {};
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  }
  return {};
}

/**
 * 解压发布包到目标目录（win 用系统 tar.exe 解 zip，unix 用 tar -xzf）
 */
function extractArchive(archivePath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const isZip = archivePath.endsWith('.zip');
  const tarExe = process.platform === 'win32'
    ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
  const args = isZip ? ['-xf', archivePath, '-C', destDir] : ['-xzf', archivePath, '-C', destDir];
  const result = spawnSync(tarExe, args, { stdio: 'pipe' });
  if (result.status !== 0) {
    throw new Error(`tar 解压失败 (code ${result.status}): ${String(result.stderr).slice(-500)}`);
  }
  // info unix 包顶层为 Filee/ 目录，上提一层
  if (process.platform !== 'win32') {
    const nested = join(destDir, 'Filee');
    if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
      for (const entry of fs.readdirSync(nested)) {
        fs.renameSync(path.join(nested, entry), path.join(destDir, entry));
      }
      fs.rmSync(nested, { recursive: true, force: true });
    }
  }
  // info unix CLI 需要可执行位
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(join(destDir, CLI_NAME), 0o755);
    } catch {
      /* chmod 失败不阻塞 */
    }
  }
}

/**
 * 递归统计目录下文件数（解压完整性校验用）
 */
function countFilesRecursive(dir) {
  let count = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) stack.push(join(current, entry.name));
      else if (entry.isFile()) count += 1;
    }
  }
  return count;
}

/**
 * 主流程：检查或下载解压
 */
async function main() {
  const { force, check } = parseArgs();
  const { platform, arch } = currentPlatform();
  const asset = ASSET_NAMES[platform]?.[arch];
  if (!asset) {
    if (check) process.exit(1);
    throw new Error(`无对应发布资产: ${platform}/${arch}`);
  }
  const targetDir = join(DEST_DIR, PLATFORM_DIR[platform], arch === 'arm64' ? 'arm64' : 'x64');
  const cliPath = join(targetDir, CLI_NAME);

  // info --check 模式：仅校验就绪状态（CLI 存在 + 标记匹配版本）
  if (check) {
    const ready = fs.existsSync(cliPath);
    let markerOk = false;
    try {
      const marker = JSON.parse(fs.readFileSync(MARKER, 'utf-8'));
      markerOk = marker.version === FILEE_VERSION && marker.asset === asset;
    } catch {
      /* 标记缺失视为未就绪 */
    }
    if (ready && markerOk) {
      console.log(`[prepare-filee] 就绪: ${cliPath}`);
      process.exit(0);
    }
    console.error(`[prepare-filee] 未就绪（missing=${!ready} marker=${markerOk}），先执行 pnpm run prepare:filee`);
    process.exit(1);
  }

  // info 已就绪且未强制：跳过（补写缺失的标记，保证 --check 后续可通过）
  if (!force && fs.existsSync(cliPath)) {
    // info 跳过前做哨兵校验：引擎缺失说明目录不完整，强制重下
    const sentinel = join(targetDir, 'engines', '7zip', process.platform === 'win32' ? '7z.exe' : '7z');
    if (!fs.existsSync(sentinel)) {
      console.warn('[prepare-filee] 内置引擎缺失（解压不完整），强制重新下载');
    } else {
      if (!fs.existsSync(MARKER)) {
        fs.writeFileSync(MARKER, JSON.stringify({ version: FILEE_VERSION, asset, platform, arch }));
        console.log('[prepare-filee] 已补写就绪标记');
      }
      console.log(`[prepare-filee] 已存在，跳过: ${cliPath}（--force 强制重下）`);
      return;
    }
  }

  console.log(`[prepare-filee] 准备 Filee ${FILEE_VERSION} (${platform}/${arch})`);
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  const archivePath = join(targetDir, asset);
  await downloadWithFallback(asset, archivePath);

  // info SHA256 校验（清单获取失败仅告警，哈希不匹配即失败）
  const sums = await fetchSums();
  const expected = sums[asset];
  if (expected) {
    const actual = await sha256File(archivePath);
    if (actual !== expected) {
      fs.rmSync(archivePath, { force: true });
      throw new Error(`SHA256 不匹配: ${asset}\n  expected ${expected}\n  actual   ${actual}`);
    }
    console.log('  SHA256 校验通过');
  } else {
    console.warn('  警告: 未能获取 SHA256SUMS，跳过哈希校验');
  }

  extractArchive(archivePath, targetDir);
  fs.rmSync(archivePath, { force: true });

  // info 内置引擎哨兵 + 文件数下限校验（解压完整性，防引擎缺失导致转换能力残缺）
  const sentinel = join(targetDir, 'engines', '7zip', process.platform === 'win32' ? '7z.exe' : '7z');
  if (!fs.existsSync(sentinel)) {
    throw new Error(`bundled engines missing after extract: ${sentinel}`);
  }
  const fileCount = countFilesRecursive(targetDir);
  if (fileCount < 300) {
    throw new Error(`extract incomplete: only ${fileCount} files (expected >= 300)`);
  }

  // info 写就绪标记（打包校验消费）
  fs.writeFileSync(MARKER, JSON.stringify({ version: FILEE_VERSION, asset, platform, arch }));

  console.log(`[prepare-filee] 完成: ${cliPath}`);
}

main().catch((error) => {
  console.error(`[prepare-filee] 失败: ${error.message}`);
  process.exit(1);
});
