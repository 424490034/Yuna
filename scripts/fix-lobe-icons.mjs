#!/usr/bin/env node
/**
 * fix-lobe-icons.mjs
 *
 * @lobehub/icons 完整性校验与自动修复（postinstall 的一环）。
 *
 * 背景：pnpm store 缓存中 @lobehub/icons 的提取内容可能损坏（多见于代理下载中断），
 * 导致 pnpm install 从 store 硬链接出不完整实例（缺 es/index.js、es/index.d.ts、es/features，
 * 仅剩部分品牌目录），进而引发渲染侧 TS2307（Cannot find module '@lobehub/icons'）。
 *
 * 本脚本在每次 pnpm install 后自动执行：
 *   1. 校验 node_modules/@lobehub/icons 实际内容是否完整（主入口 + 类型 + features + 品牌目录数阈值）
 *   2. 不完整时从当前 registry 下载带 integrity 校验的完整 tarball，替换真实 .pnpm 实例
 *
 * 用法：
 *   node scripts/fix-lobe-icons.mjs          # 校验并（必要时）自动修复
 *   node scripts/fix-lobe-icons.mjs --check  # 仅校验（exit 0=完整 / 1=不完整），不修复
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const PKG = '@lobehub/icons';
const TOP_DIR = join(ROOT, 'node_modules', PKG);
const LOCKFILE = join(ROOT, 'pnpm-lock.yaml');
// 完整 tarball 品牌目录数约 325，阈值取 300 容错
const MIN_BRAND_DIRS = 300;

const checkOnly = process.argv.includes('--check');

/**
 * 解析顶层包目录的真实路径（junction -> .pnpm 实例的真实包目录）
 * @returns {string|null} 真实目录路径，异常返回 null
 */
function resolveRealDir() {
  try {
    return realpathSync(TOP_DIR);
  } catch {
    return null;
  }
}

/**
 * 统计 es 目录下品牌目录数
 * @param {string} esDir - es 目录路径
 * @returns {number} 目录数量
 */
function countBrandDirs(esDir) {
  try {
    return readdirSync(esDir, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
  } catch {
    return 0;
  }
}

/**
 * 校验实例是否完整
 * @param {string} realDir - 真实包目录
 * @returns {boolean}
 */
function isComplete(realDir) {
  if (!realDir || !existsSync(join(realDir, 'package.json'))) return false;
  if (!existsSync(join(realDir, 'es', 'index.js'))) return false;
  if (!existsSync(join(realDir, 'es', 'index.d.ts'))) return false;
  if (!existsSync(join(realDir, 'es', 'features'))) return false;
  return countBrandDirs(join(realDir, 'es')) >= MIN_BRAND_DIRS;
}

/**
 * 从 lockfile 读取指定版本的 integrity（sha512-...）
 * @param {string} version - 包版本
 * @returns {string|null}
 */
function integrityFromLockfile(version) {
  try {
    const lock = readFileSync(LOCKFILE, 'utf8');
    const esc = version.replace(/\./g, '\\.');
    const re = new RegExp(
      `'@lobehub/icons@${esc}':\\s*resolution:\\s*\\{integrity:\\s*(sha512-[A-Za-z0-9+/=]+)`,
      'm',
    );
    const m = lock.match(re);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * 计算文件 sha512（与 lockfile integrity 同格式）
 * @param {string} file - 文件路径
 * @returns {string}
 */
function sha512Base64(file) {
  const hash = createHash('sha512');
  hash.update(readFileSync(file));
  return `sha512-${hash.digest('base64')}`;
}

/**
 * 解压 tgz 到目标目录（Windows 自带 bsdtar）
 * @param {string} tgz - tgz 路径
 * @param {string} destDir - 目标目录
 */
function extract(tgz, destDir) {
  const res = spawnSync('tar', ['-xzf', tgz, '-C', destDir], { stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`tar 解压失败: ${tgz}`);
}

/**
 * 下载完整 tarball 到临时目录并做 integrity 强校验
 * @param {string} version - 包版本
 * @returns {{tgz: string, tmp: string}} tarball 路径与临时目录
 */
function fetchTarball(version) {
  const tmp = mkdtempSync(join(tmpdir(), 'lobe-icons-fix-'));
  // Windows 下 npm 为 npm.cmd（.cmd 不可直接 spawn），必须经 shell 启动
  const res = spawnSync('npm', ['pack', `${PKG}@${version}`, '--pack-destination', tmp], {
    cwd: ROOT,
    shell: true,
    stdio: 'inherit',
  });
  if (res.status !== 0) throw new Error(`npm pack 下载 ${PKG}@${version} 失败`);

  const files = readdirSync(tmp).filter((f) => f.endsWith('.tgz'));
  if (files.length !== 1) throw new Error('npm pack 输出异常');
  const tgz = join(tmp, files[0]);

  // 与 lockfile 期望 integrity 强校验，防止下载到损坏 tarball
  const expected = integrityFromLockfile(version);
  if (expected) {
    const actual = sha512Base64(tgz);
    if (actual !== expected) {
      throw new Error(`tarball integrity 不匹配（期望 ${expected.slice(0, 24)}...，实际 ${actual.slice(0, 24)}...）`);
    }
  }
  return { tgz, tmp };
}

/**
 * 替换真实 .pnpm 实例内容（junction 保留，仅重建其指向的真实目录）
 * @param {string} realDir - 真实包目录
 * @param {string} extractedPkgDir - 解压后的 package 目录
 */
async function replaceInstance(realDir, extractedPkgDir) {
  // 先移除旧内容再复制；Windows 上 rm 后立即重建偶发 EPERM（Defender 扫描），重试一次
  try {
    rmSync(realDir, { recursive: true, force: true });
  } catch (err) {
    if (err.code === 'EPERM') {
      await sleep(200);
      rmSync(realDir, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
  cpSync(extractedPkgDir, realDir, { recursive: true });
}

/**
 * 主流程：校验 -> 必要时修复
 * @returns {number} 退出码
 */
async function main() {
  const realDir = resolveRealDir();
  if (!realDir) {
    console.log(`[fix-lobe-icons] 未找到 ${TOP_DIR}，跳过`);
    return 0;
  }

  const brandDirs = countBrandDirs(join(realDir, 'es'));
  if (isComplete(realDir)) {
    console.log(`[fix-lobe-icons] ✅ ${PKG} 完整（品牌目录 ${brandDirs} 个）`);
    return 0;
  }

  console.log(`[fix-lobe-icons] ⚠️ ${PKG} 不完整（品牌目录 ${brandDirs} 个，缺主入口/类型/features），尝试自动修复...`);
  if (checkOnly) {
    console.error(`[fix-lobe-icons] ❌ ${PKG} 不完整（--check 模式不修复）`);
    return 1;
  }

  try {
    const pkgJson = JSON.parse(readFileSync(join(realDir, 'package.json'), 'utf8'));
    const version = pkgJson.version;
    if (!version) throw new Error('无法读取已安装版本');

    const { tgz, tmp } = fetchTarball(version);
    try {
      extract(tgz, tmp);
      const extractedPkgDir = join(tmp, 'package');
      if (!isComplete(extractedPkgDir)) {
        throw new Error('下载的 tarball 解压后仍不完整');
      }
      await replaceInstance(realDir, extractedPkgDir);
      if (!isComplete(realDir)) {
        throw new Error('替换后校验仍不完整');
      }
      console.log(`[fix-lobe-icons] ✅ ${PKG}@${version} 修复完成（品牌目录 ${countBrandDirs(join(realDir, 'es'))} 个）`);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    return 0;
  } catch (err) {
    console.error(`[fix-lobe-icons] ❌ 自动修复失败: ${err.message}`);
    console.error('[fix-lobe-icons] 提示：可尝试 `pnpm store prune` 清理损坏缓存后重新 install');
    return 1;
  }
}

main().then((code) => process.exit(code));
