#!/usr/bin/env node

/**
 * bundle-openclaw.mjs
 *
 * 将 openclaw npm 包及其所有传递依赖打包到 build/openclaw/ 目录
 * 供 electron-builder 的 extraResources 使用
 *
 * pnpm 使用 content-addressable virtual store 和符号链接。
 * 简单的 node_modules/openclaw/ 复制会丢失运行时依赖。
 * 此脚本通过 pnpm virtual store BFS 递归收集所有传递依赖。
 */

import { join, dirname, basename, relative, sep } from 'path';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  cpSync,
  lstatSync,
  realpathSync,
} from 'fs';
import { fileURLToPath } from 'url';
import { cp as cpAsync } from 'fs/promises';
import { createHash } from 'node:crypto';
import { EXTRA_BUNDLED_PACKAGES } from './openclaw-bundle-config.mjs';
import { patchExtensionOpenClawSelfImports } from './openclaw-self-import-patch.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const OUTPUT = join(ROOT, 'build', 'openclaw');
const NODE_MODULES = join(ROOT, 'node_modules');

// 缓存清单路径，用于跳过未变化时的重复打包
const CACHE_MANIFEST_PATH = join(ROOT, 'build', '.openclaw-bundle-cache.json');

// 是否强制重新打包（跳过缓存）
const FORCE_BUNDLE = process.argv.includes('--force-bundle') || process.env.FORCE_OPENCLAW_BUNDLE === '1';

/**
 * 读取 node_modules 中指定包的版本号
 * @param {string} pkgName - 包名（支持 scoped）
 * @returns {string|null} 版本号，读取失败返回 null
 */
function getPackageVersion(pkgName) {
  const pkgJsonPath = join(NODE_MODULES, ...pkgName.split('/'), 'package.json');
  try {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf-8'));
    return pkg.version || null;
  } catch {
    return null;
  }
}

/**
 * 计算打包缓存键
 * 缓存键基于以下因素的哈希：
 *   1. openclaw 包版本
 *   2. 所有额外打包包（EXTRA_BUNDLED_PACKAGES）的版本
 *   3. 打包脚本自身的文件内容（bundle-openclaw.mjs、openclaw-bundle-config.mjs、openclaw-self-import-patch.mjs）
 * 任何一项变化都会导致缓存键不同，从而触发重新打包
 * @returns {string} 缓存键哈希值
 */
function computeBundleCacheKey() {
  const hash = createHash('sha256');

  // openclaw 自身版本
  const openclawVersion = getPackageVersion('openclaw');
  hash.update(`openclaw@${openclawVersion || 'unknown'}\n`);

  // 额外打包包版本
  for (const pkgName of EXTRA_BUNDLED_PACKAGES) {
    const version = getPackageVersion(pkgName);
    hash.update(`${pkgName}@${version || 'missing'}\n`);
  }

  // 打包脚本自身内容（脚本逻辑变化时缓存失效）
  const scriptFiles = [
    join(__dirname, 'bundle-openclaw.mjs'),
    join(__dirname, 'openclaw-bundle-config.mjs'),
    join(__dirname, 'openclaw-self-import-patch.mjs'),
  ];
  for (const scriptFile of scriptFiles) {
    try {
      const content = readFileSync(scriptFile, 'utf-8');
      hash.update(content);
    } catch {
      // 文件读取失败，加入标记使缓存键变化
      hash.update(`missing:${scriptFile}\n`);
    }
  }

  return hash.digest('hex');
}

/**
 * 检查缓存是否有效
 * @param {string} cacheKey - 当前计算的缓存键
 * @returns {{ valid: boolean, manifest: object|null }}
 */
function checkBundleCache(cacheKey) {
  if (!existsSync(CACHE_MANIFEST_PATH)) {
    return { valid: false, manifest: null };
  }

  try {
    const manifest = JSON.parse(readFileSync(CACHE_MANIFEST_PATH, 'utf-8'));

    // 缓存键不匹配，缓存失效
    if (manifest.cacheKey !== cacheKey) {
      return { valid: false, manifest };
    }

    // 输出目录不存在，缓存失效
    if (!existsSync(OUTPUT)) {
      return { valid: false, manifest };
    }

    // 验证关键文件是否存在
    const entryExists = existsSync(join(OUTPUT, 'openclaw.mjs'));
    const distExists = existsSync(join(OUTPUT, 'dist', 'entry.js'));
    if (!entryExists || !distExists) {
      return { valid: false, manifest };
    }

    return { valid: true, manifest };
  } catch {
    return { valid: false, manifest: null };
  }
}

/**
 * 写入缓存清单
 * @param {string} cacheKey - 缓存键
 * @param {{ fileCount: number, totalSize: number }} stats - 打包统计信息
 */
function writeBundleCacheManifest(cacheKey, stats) {
  const manifest = {
    cacheKey,
    createdAt: new Date().toISOString(),
    stats,
  };

  try {
    // 确保目录存在
    mkdirSync(dirname(CACHE_MANIFEST_PATH), { recursive: true });
    writeFileSync(CACHE_MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  } catch {
    // 写入缓存清单失败不影响打包结果
    console.warn('   ⚠️  缓存清单写入失败，下次打包将重新执行');
  }
}

// info 打包时保留的 OpenClaw 内置技能白名单
// v0.4.13 起 sanitizeOpenClawConfig 启用 skill-creator，禁用 skill_workshop 自动模式
// 打包时只保留 skill-creator，删除其他内置技能以减小包体积
const BUNDLED_OPENCLAW_SKILL_ALLOWLIST = new Set(['skill-creator']);

// realpath 缓存，避免重复解析符号链接
const realpathCache = new Map();

/**
 * 缓存的 realpath 解析
 */
function cachedRealpath(path) {
  if (realpathCache.has(path)) {
    return realpathCache.get(path);
  }
  try {
    const result = realpathSync(path);
    realpathCache.set(path, result);
    return result;
  } catch {
    realpathCache.set(path, null);
    return null;
  }
}

console.log('📦 正在打包 openclaw...');
console.log('   输出目录:', OUTPUT);

// 缓存检查：如果依赖版本和打包脚本均未变化，跳过重复打包
if (!FORCE_BUNDLE) {
  const cacheKey = computeBundleCacheKey();
  const { valid, manifest } = checkBundleCache(cacheKey);

  if (valid) {
    console.log('   ✅ 缓存命中，跳过打包');
    console.log(`   缓存创建于: ${manifest.createdAt}`);
    console.log(`   缓存键: ${cacheKey.substring(0, 12)}...`);
    console.log(`   文件数: ${manifest.stats?.fileCount?.toLocaleString() || '未知'}`);
    console.log(`   总大小: ${formatBytes(manifest.stats?.totalSize || 0)}`);
    console.log('   (使用 --force-bundle 强制重新打包)');
    process.exit(0);
  }

  if (manifest) {
    console.log(`   ℹ️  缓存未命中（依赖版本或打包脚本已变化），将重新打包`);
  }
} else {
  console.log('   ⚠️  --force-bundle 已指定，强制重新打包');
}

// Windows 上 pnpm virtual store 路径可能超过 MAX_PATH (260 字符)
function normWin(p) {
  if (process.platform !== 'win32') return p;
  if (p.startsWith('\\\\?\\')) return p;
  return '\\\\?\\' + p.replace(/\//g, '\\');
}

// 健壮的目录删除，处理 Windows 上 ENOTEMPTY/EACCES/EPERM 错误
function removeDirRobust(targetDir) {
  if (!existsSync(targetDir)) return;

  try {
    rmSync(targetDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (existsSync(targetDir) && (code === 'EACCES' || code === 'ENOTEMPTY' || code === 'EPERM')) {
      // 兜底：使用 rimraf 风格的递归删除
      try {
        const entries = readdirSync(targetDir);
        for (const entry of entries) {
          removeDirRobust(join(targetDir, entry));
        }
        rmSync(targetDir, { force: true });
      } catch {
        // 最终兜底
      }
    } else {
      throw error;
    }
  }
}

// 复制 openclaw 包时过滤掉 node_modules/.bin 目录
// 开发模式下 pnpm 可能在 openclaw 包中创建了 node_modules 符号链接
function shouldCopyOpenClawPackageEntry(src) {
  const rel = relative(openclawReal, src);
  if (!rel || rel.startsWith('..')) return true;
  const parts = rel.split(sep);

  for (let i = 0; i < parts.length - 1; i += 1) {
    if (parts[i] === 'node_modules' && parts[i + 1] === '.bin') {
      return false;
    }
  }

  return true;
}

/**
 * 修剪打包的 OpenClaw 内置技能，只保留白名单中的技能
 * v0.4.13 起 sanitizeOpenClawConfig 启用 skill-creator，打包时只保留此技能
 * @param {string} skillsRoot - openclaw/skills 目录路径
 * @returns {{ removed: number, kept: string[] }}
 */
function trimBundledOpenClawSkills(skillsRoot) {
  if (!existsSync(skillsRoot)) return { removed: 0, kept: [...BUNDLED_OPENCLAW_SKILL_ALLOWLIST] };

  let removed = 0;
  for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (BUNDLED_OPENCLAW_SKILL_ALLOWLIST.has(entry.name)) continue;

    const skillDir = join(skillsRoot, entry.name);
    if (!existsSync(join(skillDir, 'SKILL.md'))) continue;
    rmSync(skillDir, { recursive: true, force: true });
    removed += 1;
  }

  return { removed, kept: [...BUNDLED_OPENCLAW_SKILL_ALLOWLIST] };
}

// 1. 解析 node_modules/openclaw 的真实路径（跟随 pnpm 符号链接）
const openclawLink = join(NODE_MODULES, 'openclaw');
if (!existsSync(openclawLink)) {
  console.error('❌ node_modules/openclaw 不存在，请先运行 npm install');
  process.exit(1);
}

let openclawReal;
try {
  openclawReal = cachedRealpath(openclawLink) || openclawLink;
} catch {
  openclawReal = openclawLink;
}

console.log('   openclaw 路径:', openclawReal);

// 2. 清理并创建输出目录
removeDirRobust(OUTPUT);
mkdirSync(OUTPUT, { recursive: true });
mkdirSync(join(OUTPUT, 'node_modules'), { recursive: true });

// 2b. 清理开发模式下预填充的扩展运行时依赖
// linkExtensionDepsFromProjectRoot 会在开发启动时将依赖复制到 pnpm virtual store 中的
// openclaw/dist/extensions/<ext>/node_modules/ 和 openclaw/node_modules/ 目录
// 这些文件不应被打包（bundle 脚本的 step 5b 会从项目 node_modules 正确收集依赖）
const devExtDir = join(openclawReal, 'dist', 'extensions');
if (existsSync(devExtDir)) {
  let devCleanCount = 0;
  for (const extEntry of readdirSync(devExtDir, { withFileTypes: true })) {
    if (!extEntry.isDirectory()) continue;
    const extNM = join(devExtDir, extEntry.name, 'node_modules');
    if (!existsSync(extNM)) continue;
    try {
      rmSync(extNM, { recursive: true, force: true });
      devCleanCount++;
    } catch { /* ignore */ }
  }
  if (devCleanCount > 0) {
    console.log(`   清理了 ${devCleanCount} 个开发模式预填充的扩展 node_modules`);
  }
}

// 清理 openclaw/node_modules 中开发模式预填充的依赖
// 原始 openclaw 包不应包含 node_modules 目录
const devTopNM = join(openclawReal, 'node_modules');
if (existsSync(devTopNM)) {
  try {
    rmSync(devTopNM, { recursive: true, force: true });
    console.log('   清理了开发模式预填充的 openclaw/node_modules');
  } catch { /* ignore */ }
}

// 3. 将 openclaw 包本身复制到 OUTPUT 根目录
console.log('   复制 openclaw 包...');
cpSync(normWin(openclawReal), normWin(OUTPUT), {
  recursive: true,
  dereference: true,
  filter: shouldCopyOpenClawPackageEntry,
});

// 3b. 修剪打包的内置技能，只保留白名单中的 skill-creator
const bundledSkillsTrim = trimBundledOpenClawSkills(join(OUTPUT, 'skills'));
if (bundledSkillsTrim.removed > 0) {
  console.log(`   修剪内置技能: 删除 ${bundledSkillsTrim.removed} 个，保留 ${bundledSkillsTrim.kept.join(', ')}`);
}

// 4. 通过 pnpm virtual store BFS 递归收集所有传递依赖
//
// pnpm 结构示例：
//   .pnpm/openclaw@ver/node_modules/
//     openclaw/          <- 真实文件
//     chalk/            <- 符号链接 -> .pnpm/chalk@ver/node_modules/chalk
//     @clack/prompts/  <- 符号链接 -> .pnpm/@clack+prompts@ver/node_modules/@clack/prompts
//
//   .pnpm/@clack+prompts@ver/node_modules/
//     @clack/prompts/  <- 真实文件
//     @clack/core/     <- 符号链接（传递依赖，不在 openclaw 的 siblings 中！）
//
// 我们从 openclaw 的 virtual store node_modules 开始 BFS，
// 跟随每个符号链接发现目标自己的 virtual store node_modules 及其依赖。

const collected = new Map(); // realPath -> packageName (用于去重)
const queue = []; // BFS 队列，存放 virtual-store node_modules 目录

/**
 * 给定一个包的真实路径，找到包含它的 virtual-store node_modules。
 * 例如：.pnpm/chalk@5.4.1/node_modules/chalk -> .pnpm/chalk@5.4.1/node_modules
 */
function getVirtualStoreNodeModules(realPkgPath) {
  let dir = realPkgPath;
  while (dir !== dirname(dir)) {
    if (basename(dir) === 'node_modules') {
      return dir;
    }
    dir = dirname(dir);
  }
  return null;
}

/**
 * 列出 virtual-store node_modules 目录中的所有包条目。
 * 返回 { name, fullPath } 数组。
 */
function listPackages(nodeModulesDir) {
  const result = [];
  const nDir = normWin(nodeModulesDir);
  if (!existsSync(nDir)) return result;

  for (const entry of readdirSync(nDir)) {
    if (entry === '.bin') continue;
    // 使用原始（非 normWin）路径，以便调用者正确地在 fullPath 上调用 getVirtualStoreNodeModules()
    const entryPath = join(nodeModulesDir, entry);

    if (entry.startsWith('@')) {
      try {
        const scopeEntries = readdirSync(normWin(entryPath));
        for (const sub of scopeEntries) {
          result.push({
            name: `${entry}/${sub}`,
            fullPath: join(entryPath, sub),
          });
        }
      } catch {
        // 不是目录，跳过
      }
    } else {
      result.push({ name: entry, fullPath: entryPath });
    }
  }
  return result;
}

// 从 openclaw 的 virtual store node_modules 开始 BFS
const openclawVirtualNM = getVirtualStoreNodeModules(openclawReal);
if (!openclawVirtualNM) {
  console.error('❌ 无法确定 openclaw 的 pnpm virtual store');
  process.exit(1);
}

console.log('   Virtual store 根目录:', openclawVirtualNM);
queue.push({ nodeModulesDir: openclawVirtualNM, skipPkg: 'openclaw' });

const SKIP_PACKAGES = new Set([
  // info 额外打包的扩展可能声明 openclaw 为 peer/optional 依赖
  // bundle 已将 openclaw 内容复制到 OUTPUT 根目录，不需要重复副本
  'openclaw',
  'typescript',
  '@playwright/test',
  // @discordjs/opus 是为系统 Node.js ABI 编译的原生 .node 插件。
  // Gateway 在 Electron 的 utilityProcess 中运行，具有不同的 ABI，
  // 所以二进制文件会失败并显示 "Cannot find native binding"。
  // 该包是可选的 — openclaw 在不存在时会优雅降级
  // （仅影响 Discord 语音功能；文本聊天正常）。
  '@discordjs/opus',
]);
const SKIP_SCOPES = ['@cloudflare/', '@types/'];
let skippedDevCount = 0;

while (queue.length > 0) {
  const { nodeModulesDir, skipPkg } = queue.shift();
  const packages = listPackages(nodeModulesDir);

  for (const { name, fullPath } of packages) {
    // 跳过拥有此 virtual store 条目的包（它是包本身，不是依赖）
    if (name === skipPkg) continue;

    if (SKIP_PACKAGES.has(name) || SKIP_SCOPES.some((s) => name.startsWith(s))) {
      skippedDevCount++;
      continue;
    }

    // info 使用缓存的 realpath 解析符号链接
    let realPath;
    try {
      realPath = cachedRealpath(fullPath);
      if (!realPath) continue;
    } catch {
      continue; // 损坏的符号链接，跳过
    }

    if (collected.has(realPath)) continue; // 已经访问过
    collected.set(realPath, name);

    // 找到这个包自己的 virtual store node_modules 以发现其依赖
    const depVirtualNM = getVirtualStoreNodeModules(realPath);
    if (depVirtualNM && depVirtualNM !== nodeModulesDir) {
      // 确定包在自己的 virtual store 中的"自身名称"
      // 对于 scoped: @clack/core -> 扫描时跳过 "@clack/core"
      queue.push({ nodeModulesDir: depVirtualNM, skipPkg: name });
    }
  }
}

console.log(`   发现 ${collected.size} 个包（直接 + 传递）`);
console.log(`   跳过 ${skippedDevCount} 个开发专用包引用`);

// 4b. 收集 Electron 主进程需要的额外包（不是 openclaw 的依赖）
// 这些包在运行时从 openclaw 上下文解析（通过 createRequire）
// 所以它们必须存在于 bundled openclaw/node_modules/ 中
// 额外包列表从 openclaw-bundle-config.mjs 导入

let extraCount = 0;
for (const pkgName of EXTRA_BUNDLED_PACKAGES) {
  const pkgLink = join(NODE_MODULES, ...pkgName.split('/'));
  if (!existsSync(pkgLink)) {
    console.log(`   ⚠️  额外包 ${pkgName} 不在 node_modules 中，跳过`);
    continue;
  }

  let pkgReal;
  try {
    pkgReal = cachedRealpath(pkgLink);
    if (!pkgReal) continue;
  } catch {
    continue;
  }

  if (!collected.has(pkgReal)) {
    collected.set(pkgReal, pkgName);
    extraCount++;

    // BFS 这个包的传递依赖
    const depVirtualNM = getVirtualStoreNodeModules(pkgReal);
    if (depVirtualNM) {
      const extraQueue = [{ nodeModulesDir: depVirtualNM, skipPkg: pkgName }];
      while (extraQueue.length > 0) {
        const { nodeModulesDir, skipPkg } = extraQueue.shift();
        const packages = listPackages(nodeModulesDir);
        for (const { name, fullPath } of packages) {
          if (name === skipPkg) continue;
          if (SKIP_PACKAGES.has(name) || SKIP_SCOPES.some((s) => name.startsWith(s))) continue;
          let realPath;
          try {
            realPath = cachedRealpath(fullPath);
            if (!realPath) continue;
          } catch {
            continue;
          }
          if (collected.has(realPath)) continue;
          collected.set(realPath, name);
          extraCount++;
          const innerVirtualNM = getVirtualStoreNodeModules(realPath);
          if (innerVirtualNM && innerVirtualNM !== nodeModulesDir) {
            extraQueue.push({ nodeModulesDir: innerVirtualNM, skipPkg: name });
          }
        }
      }
    }
  }
}

if (extraCount > 0) {
  console.log(`   添加了 ${extraCount} 个额外包（+ 传递依赖）用于 Electron 主进程`);
}

// 5. 将所有收集的包复制到 OUTPUT/node_modules/（扁平结构）
//
// 重要：BFS 保证直接依赖在传递依赖之前被遇到。
// 当同一包名出现在不同版本时（例如，直接依赖的 chalk@5 和传递依赖的 chalk@4），
// 我们保留第一个（直接依赖版本）并跳过后面的重复项。
const outputNodeModules = join(OUTPUT, 'node_modules');
mkdirSync(outputNodeModules, { recursive: true });

const copiedNames = new Set(); // 跟踪已复制的包名
let copiedCount = 0;
let skippedDupes = 0;

// 并行复制配置
const BATCH_SIZE = 20; // 每批处理 20 个包

/**
 * 异步复制目录
 */
async function copyDirAsync(src, dest) {
  if (!existsSync(src)) return false;
  try {
    await cpAsync(normWin(src), normWin(dest), { recursive: true, dereference: true });
    return true;
  } catch (err) {
    // EEXIST 错误可忽略（目标已存在，可能是其他并行任务已复制）
    if (err.code === 'EEXIST') {
      return true;
    }
    console.warn(`   ⚠️  跳过 ${src}: ${err.message}`);
    return false;
  }
}

// 将收集的包转换为数组，优先复制 EXTRA_BUNDLED_PACKAGES 中的包版本
// 当同一包名出现在不同版本时（如额外指定的 chalk@5 和传递依赖的 chalk@4），
// 确保额外指定的版本优先被复制
const preferredBundledPackages = new Set(EXTRA_BUNDLED_PACKAGES);
const preferredBundledPackageRealPaths = new Set();
for (const pkgName of EXTRA_BUNDLED_PACKAGES) {
  const pkgLink = join(NODE_MODULES, ...pkgName.split('/'));
  if (!existsSync(pkgLink)) continue;
  try {
    preferredBundledPackageRealPaths.add(realpathSync(pkgLink));
  } catch {
    // ignore
  }
}

const entries = [...collected.entries()].sort(([leftRealPath, leftName], [rightRealPath, rightName]) => {
  const leftPreferredRealPath = preferredBundledPackageRealPaths.has(leftRealPath);
  const rightPreferredRealPath = preferredBundledPackageRealPaths.has(rightRealPath);
  if (leftPreferredRealPath !== rightPreferredRealPath) return leftPreferredRealPath ? -1 : 1;

  const leftPreferred = preferredBundledPackages.has(leftName);
  const rightPreferred = preferredBundledPackages.has(rightName);
  if (leftPreferred !== rightPreferred) return leftPreferred ? -1 : 1;

  return 0;
});
const totalPackages = entries.length;

console.log(`   开始并行复制 ${totalPackages} 个包（批大小: ${BATCH_SIZE}）...`);

// 分批并行复制
const startTime = Date.now();
let processedCount = 0;

for (let i = 0; i < entries.length; i += BATCH_SIZE) {
  const batch = entries.slice(i, i + BATCH_SIZE);

  // 并行处理当前批次
  const results = await Promise.all(
    batch.map(async ([realPath, pkgName]) => {
      // 检查是否已复制（同名包）
      if (copiedNames.has(pkgName)) {
        return { skipped: true };
      }

      const dest = join(outputNodeModules, pkgName);

      try {
        // 同步创建目录（必须同步，因为后续复制依赖它）
        // 使用 try-catch 处理竞态条件：并行复制时多个包可能同时创建同一目录
        const destDir = dirname(dest);
        if (!existsSync(normWin(destDir))) {
          try {
            mkdirSync(normWin(destDir), { recursive: true });
          } catch (mkdirErr) {
            // EEXIST 错误可忽略（其他并行任务已创建该目录）
            if (mkdirErr.code !== 'EEXIST') {
              throw mkdirErr;
            }
          }
        }

        // 异步复制
        const success = await copyDirAsync(realPath, dest);
        if (success) {
          copiedNames.add(pkgName);
          return { success: true, pkgName };
        }
        return { success: false };
      } catch (err) {
        console.warn(`   ⚠️  跳过 ${pkgName}: ${err.message}`);
        return { success: false };
      }
    })
  );

  // 统计结果
  for (const result of results) {
    if (result.skipped) {
      skippedDupes++;
    } else if (result.success) {
      copiedCount++;
    }
  }

  processedCount += batch.length;

  // 显示进度
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  const progress = Math.round((processedCount / totalPackages) * 100);
  if (processedCount % 50 === 0 || processedCount === totalPackages) {
    console.log(`   进度: ${processedCount}/${totalPackages} (${progress}%) - ${elapsed}s`);
  }
}

const totalTime = ((Date.now() - startTime) / 1000).toFixed(1);
console.log(`   ✅ 复制完成，耗时 ${totalTime}s`);

// 5.1 补充缺失的子依赖（hoisted 到顶层 node_modules 的包）
// pnpm 可能将某些依赖提升到顶层 node_modules，导致 BFS 遍历时遗漏
console.log('   检查缺失的子依赖...');
let missingDepCount = 0;
const TOP_LEVEL_NM = join(ROOT, 'node_modules');

/**
 * 异步查找并复制缺失依赖
 */
async function findAndCopyMissingDepAsync(depName) {
  if (copiedNames.has(depName)) return false;

  const depPath = join(TOP_LEVEL_NM, depName);
  if (!existsSync(depPath)) return false;

  let realDepPath;
  try { realDepPath = cachedRealpath(depPath) || depPath; } catch { realDepPath = depPath; }
  if (!existsSync(realDepPath)) return false;

  const dest = join(outputNodeModules, depName);
  try {
    const destDir = dirname(dest);
    if (!existsSync(normWin(destDir))) {
      try {
        mkdirSync(normWin(destDir), { recursive: true });
      } catch (mkdirErr) {
        if (mkdirErr.code !== 'EEXIST') {
          throw mkdirErr;
        }
      }
    }
    await cpAsync(normWin(realDepPath), normWin(dest), { recursive: true, dereference: true });
    copiedNames.add(depName);
    return true;
  } catch (err) {
    if (err.code === 'EEXIST') {
      copiedNames.add(depName);
      return true;
    }
    return false;
  }
}

// 收集所有需要检查的依赖
const depsToCheck = [];
for (const pkgName of copiedNames) {
  const pkgJsonPath = join(outputNodeModules, pkgName, 'package.json');
  if (!existsSync(pkgJsonPath)) continue;

  try {
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf-8'));
    const deps = pkgJson.dependencies || {};
    for (const depName of Object.keys(deps)) {
      if (!copiedNames.has(depName)) {
        depsToCheck.push({ depName, requiredBy: pkgName });
      }
    }
  } catch { /* ignore */ }
}

// 并行检查并复制缺失依赖
if (depsToCheck.length > 0) {
  console.log(`   检查 ${depsToCheck.length} 个可能缺失的依赖...`);

  const missingDeps = [];
  const checkResults = await Promise.all(
    depsToCheck.map(async ({ depName, requiredBy }) => {
      const found = await findAndCopyMissingDepAsync(depName, requiredBy);
      return { depName, requiredBy, found };
    })
  );

  for (const { depName, found } of checkResults) {
    if (found) {
      missingDepCount++;
      missingDeps.push(depName);
    }
  }

  if (missingDeps.length > 0) {
    console.log(`   📦 补充缺失依赖: ${missingDeps.slice(0, 5).join(', ')}${missingDeps.length > 5 ? '...' : ''}`);
  }
}

if (missingDepCount > 0) {
  console.log(`   ✅ 补充了 ${missingDepCount} 个缺失的子依赖`);
}

// 5b. 合并内置扩展 node_modules 到顶层 node_modules
// OpenClaw 3.31+ 将内置扩展（telegram、discord等）放在 dist/extensions/<ext>/node_modules/
// Rollup 打包器在 dist/ 根目录创建共享 chunk（如 sticker-cache-*.js），这些 chunk 会 eager import 扩展特定包（如 grammy）
// Node.js 从导入文件目录向上解析裸说明符：dist/ → openclaw/ → openclaw/node_modules/
// 它不会搜索 dist/extensions/telegram/node_modules/
// 修复：将扩展依赖复制到顶层 node_modules/ 使共享 chunk 可以解析
const extensionsDir = join(OUTPUT, 'dist', 'extensions');

function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function listPackageDeps(pkgJson) {
  return Object.keys({
    ...(pkgJson?.dependencies && typeof pkgJson.dependencies === 'object' ? pkgJson.dependencies : {}),
    ...(pkgJson?.optionalDependencies && typeof pkgJson.optionalDependencies === 'object' ? pkgJson.optionalDependencies : {}),
  }).sort((a, b) => a.localeCompare(b));
}

let mergedExtCount = 0;
let mirroredExtRuntimeDeps = 0;
if (existsSync(extensionsDir)) {
  for (const extEntry of readdirSync(extensionsDir, { withFileTypes: true })) {
    if (!extEntry.isDirectory()) continue;
    const extRoot = join(extensionsDir, extEntry.name);
    const extNM = join(extRoot, 'node_modules');

    if (existsSync(extNM)) {
      for (const pkgEntry of readdirSync(extNM, { withFileTypes: true })) {
        if (!pkgEntry.isDirectory() || pkgEntry.name === '.bin') continue;
        const srcPkg = join(extNM, pkgEntry.name);

        if (pkgEntry.name.startsWith('@')) {
          let scopeEntries;
          try { scopeEntries = readdirSync(srcPkg, { withFileTypes: true }); } catch { continue; }
          for (const scopeEntry of scopeEntries) {
            if (!scopeEntry.isDirectory()) continue;
            const scopedName = `${pkgEntry.name}/${scopeEntry.name}`;
            if (copiedNames.has(scopedName)) continue;
            const srcScoped = join(srcPkg, scopeEntry.name);
            const destScoped = join(outputNodeModules, pkgEntry.name, scopeEntry.name);
            try {
              mkdirSync(dirname(destScoped), { recursive: true });
              cpSync(normWin(srcScoped), normWin(destScoped), { recursive: true, dereference: true });
              copiedNames.add(scopedName);
              mergedExtCount++;
            } catch { /* skip on copy error */ }
          }
        } else {
          if (copiedNames.has(pkgEntry.name)) continue;
          const destPkg = join(outputNodeModules, pkgEntry.name);
          try {
            cpSync(normWin(srcPkg), normWin(destPkg), { recursive: true, dereference: true });
            copiedNames.add(pkgEntry.name);
            mergedExtCount++;
          } catch { /* skip on copy error */ }
        }
      }
    }

    // 将已解析的运行时依赖镜像到扩展的 node_modules 中
    const extPkg = readJsonSafe(join(extRoot, 'package.json'));
    for (const depName of listPackageDeps(extPkg)) {
      const srcPkg = join(outputNodeModules, ...depName.split('/'));
      const destPkg = join(extNM, ...depName.split('/'));
      if (!existsSync(srcPkg) || existsSync(destPkg)) continue;
      try {
        mkdirSync(dirname(destPkg), { recursive: true });
        cpSync(normWin(srcPkg), normWin(destPkg), { recursive: true, dereference: true });
        mirroredExtRuntimeDeps++;
      } catch { /* skip on copy error */ }
    }
  }
}

if (mergedExtCount > 0) {
  console.log(`   合并了 ${mergedExtCount} 个扩展包到顶层 node_modules`);
}
if (mirroredExtRuntimeDeps > 0) {
  console.log(`   镜像了 ${mirroredExtRuntimeDeps} 个扩展运行时依赖到 dist/extensions/*/node_modules`);
}

// 5c. 补丁内置扩展 package.json
function patchBundledExtensionPackageJsons(extensionsRoot) {
  let patchedCount = 0;

  const discordPkgPath = join(extensionsRoot, 'discord', 'package.json');
  if (existsSync(discordPkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(discordPkgPath, 'utf8'));
      if (pkg?.dependencies?.opusscript === '^0.0.8') {
        pkg.dependencies.opusscript = '^0.1.1';
        writeFileSync(discordPkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
        patchedCount++;
        console.log('   🩹 补丁 discord 运行时依赖版本: opusscript ^0.0.8 -> ^0.1.1');
      }
    } catch {
      // ignore
    }
  }

  return patchedCount;
}

patchBundledExtensionPackageJsons(extensionsDir);

// 6. 清理包以减少包大小
console.log('   清理不需要的文件...');
cleanupDir(OUTPUT);

// 6b. 删除大型非必要目录以减小包体积
const LARGE_REMOVALS = [
  'node_modules/pdfjs-dist/legacy',
  'node_modules/pdfjs-dist/types',
  'node_modules/node-llama-cpp/llama',
  'node_modules/koffi/src',
  'node_modules/koffi/vendor',
  'node_modules/koffi/doc',
  'dist/extensions/feishu',
];
let largeRemovalCount = 0;
for (const rel of LARGE_REMOVALS) {
  const target = join(OUTPUT, rel);
  if (existsSync(target)) {
    try {
      rmSync(target, { recursive: true, force: true });
      largeRemovalCount++;
    } catch { /* ignore */ }
  }
}
if (largeRemovalCount > 0) {
  console.log(`   删除了 ${largeRemovalCount} 个大型非必要目录`);
}

// 7. 修复已知损坏的模块（Node.js 22+ ESM 互操作问题）
console.log('   检查需要补丁的模块...');
patchBrokenModules(outputNodeModules);

// 7b. 补丁打包运行时（spawn/PTY windowsHide + 浏览器工具提示）
console.log('   检查运行时补丁...');
patchBundledRuntime(OUTPUT);

// 7c. 补丁 OpenClaw 插件 SDK 自引用导入
const openclawSelfImportPatch = patchExtensionOpenClawSelfImports(OUTPUT);
if (openclawSelfImportPatch.specifiersPatched > 0) {
  console.log(`   🩹 重写了 ${openclawSelfImportPatch.specifiersPatched} 个 OpenClaw plugin-sdk 自引用（在 ${openclawSelfImportPatch.filesPatched} 个扩展文件中）`);
}

// 7c. 复制 npm-cli.js 到 openclaw 输出目录
// electron-builder 的 extraResources 对 node_modules 有特殊过滤，打包后 npm-cli.js 可能丢失
// 优先使用 resources/bin；如果本地还没预下载，就直接回退到当前 Node 安装目录
const resourcesBinRoot = join(ROOT, 'resources', 'bin');
const npmCliCandidates = [
  join(resourcesBinRoot, `win32-${process.arch}`, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
];
const srcNpmCli = npmCliCandidates.find((candidate) => existsSync(candidate));
if (srcNpmCli) {
  const npmBinDir = join(OUTPUT, 'node_modules', 'npm', 'bin');
  mkdirSync(npmBinDir, { recursive: true });
  cpSync(normWin(srcNpmCli), normWin(join(npmBinDir, 'npm-cli.js')));
  // npm-cli.js 需要 package.json 才能被 OpenClaw 的 isNpmCliPath 识别
  const srcNpmPkg = join(dirname(srcNpmCli), '..', 'package.json');
  if (existsSync(srcNpmPkg)) {
    cpSync(normWin(srcNpmPkg), normWin(join(OUTPUT, 'node_modules', 'npm', 'package.json')));
  }
  const sourceLabel = srcNpmCli.startsWith(resourcesBinRoot) ? 'resources/bin' : '当前 Node 安装';
  console.log(`   复制了 npm-cli.js 到 openclaw/node_modules/npm/bin/（来源: ${sourceLabel}）`);
} else {
  console.warn('   ⚠️  npm-cli.js 在 resources/bin 和当前 Node 安装中都不存在，跳过复制');
}

// 8. 验证打包结果
console.log('');
console.log('🔍 验证打包结果...');

const entryExists = existsSync(join(OUTPUT, 'openclaw.mjs'));
const distExists = existsSync(join(OUTPUT, 'dist', 'entry.js'));

// 验证关键依赖（openclaw 内容在根目录，其他依赖在 node_modules）
const criticalDeps = [
  { name: 'openclaw', path: OUTPUT, checkPkgJson: true },  // openclaw 内容在根目录
  { name: 'chalk', path: outputNodeModules },
  { name: 'express', path: outputNodeModules },
  { name: '@clack/prompts', path: outputNodeModules },
];

const missingDeps = [];
for (const { name, path, checkPkgJson } of criticalDeps) {
  // 对于 openclaw，检查 package.json 是否存在（内容在根目录）
  if (checkPkgJson) {
    if (!existsSync(join(path, 'package.json'))) {
      missingDeps.push(name);
    }
  } else {
    if (!existsSync(join(path, name))) {
      missingDeps.push(name);
    }
  }
}

// 8b. 验证 runtime 一致性：确保所有 server.impl 导入的 runtime 模块都包含 sessionExtension
// 避免 OpenClaw 同一版本号下 npm 包被重新发布导致 runtime chunk 新旧混入的问题
console.log('   验证 runtime 一致性...');
const distDir = join(OUTPUT, 'dist');
let runtimeInconsistent = false;
let runtimeFileCache = new Map();

/**
 * 检查 runtime 文件中是否包含 sessionExtension
 */
function runtimeFileHasSessionExtension(runtimePath) {
  if (runtimeFileCache.has(runtimePath)) {
    return runtimeFileCache.get(runtimePath);
  }
  try {
    const content = readFileSync(runtimePath, 'utf-8');
    // 检查的是插件注册表状态中是否初始化了 sessionExtension
    // 新旧 runtime 的关键区别在于 state.httpRoute 之后的 sessionExtension 字段
    const hasSessionExt = content.includes('sessionExtension:') &&
      (content.includes('isRegistryPinned') || content.includes('pinActivePluginSessionExtension'));
    runtimeFileCache.set(runtimePath, hasSessionExt);
    return hasSessionExt;
  } catch {
    runtimeFileCache.set(runtimePath, false);
    return false;
  }
}

for (const implFile of readdirSync(distDir)) {
  if (!implFile.startsWith('server.impl-') || !implFile.endsWith('.js')) continue;
  const implPath = join(distDir, implFile);
  const implContent = readFileSync(implPath, 'utf-8');

  // 提取 server.impl 导入的 runtime 模块名，如 runtime-Bn9lQ3kL.js
  const runtimeMatch = implContent.match(/from\s+"\.\/(runtime-\w+\.js)"/);
  if (!runtimeMatch) continue;

  const runtimeName = runtimeMatch[1];
  const runtimePath = join(distDir, runtimeName);

  if (!existsSync(runtimePath)) {
    console.error(`   ❌ ${implFile} 引用的 ${runtimeName} 不存在`);
    runtimeInconsistent = true;
    continue;
  }

  if (!runtimeFileHasSessionExtension(runtimePath)) {
    console.error(`   ❌ ${implFile} 引用的 ${runtimeName} 缺少 sessionExtension，存在 runtime 混入风险`);
    runtimeInconsistent = true;
  } else {
    console.log(`   ✓ ${implFile} → ${runtimeName} sessionExtension 正常`);
  }
}

if (runtimeInconsistent) {
  console.error('❌ runtime 一致性验证失败: 存在不包含 sessionExtension 的旧版 runtime 模块！');
  console.error('   请更新 node_modules/openclaw 到最新版本后重新打包');
  process.exit(1);
}

// 统计打包结果（单次遍历同时统计文件数和总大小）
const dirStats = analyzeDirectory(OUTPUT);
const totalFiles = dirStats.fileCount;
const totalSize = dirStats.totalSize;

console.log('');
console.log('✅ 打包完成:', OUTPUT);
console.log(`   唯一包已复制: ${copiedCount}`);
console.log(`   缺失依赖补充: ${missingDepCount}`);
console.log(`   开发专用包跳过: ${skippedDevCount}`);
console.log(`   重复版本跳过: ${skippedDupes}`);
console.log(`   总计发现: ${collected.size}`);
console.log(`   总文件数: ${totalFiles.toLocaleString()}`);
console.log(`   总大小: ${formatBytes(totalSize)}`);
console.log(`   openclaw.mjs: ${entryExists ? '✓' : '✗'}`);
console.log(`   dist/entry.js: ${distExists ? '✓' : '✗'}`);

if (!entryExists || !distExists) {
  console.error('❌ 打包验证失败: 缺少关键文件!');
  process.exit(1);
}

if (missingDeps.length > 0) {
  console.error(`❌ 打包验证失败: 缺少关键依赖: ${missingDeps.join(', ')}`);
  process.exit(1);
}

console.log('✅ 打包验证通过');

// 打包成功后写入缓存清单，下次打包可跳过未变化的重复工作
if (!FORCE_BUNDLE) {
  writeBundleCacheManifest(computeBundleCacheKey(), { fileCount: totalFiles, totalSize });
  console.log('   💾 缓存清单已写入，下次打包将自动跳过');
}

/**
 * 单次遍历目录同时统计文件数和总大小（合并原 countFiles + getDirectorySize）
 * @param {string} dir - 要统计的目录路径
 * @returns {{ fileCount: number, totalSize: number }}
 */
function analyzeDirectory(dir) {
  let fileCount = 0;
  let totalSize = 0;

  function walk(d) {
    if (!existsSync(d)) return;
    const entries = readdirSync(d);
    for (const entry of entries) {
      const full = join(d, entry);
      try {
        const stat = lstatSync(full);
        if (stat.isDirectory()) {
          walk(full);
        } else {
          fileCount++;
          totalSize += stat.size;
        }
      } catch { /* ignore */ }
    }
  }

  walk(dir);
  return { fileCount, totalSize };
}

/**
 * 格式化字节大小
 */
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/**
 * 清理不需要的文件
 * 注意：保留 docs/reference/templates 目录，OpenClaw 运行时需要模板文件
 */
function cleanupDir(dir) {
  if (!existsSync(dir)) return;

  const REMOVE_DIRS = new Set([
    'test',
    'tests',
    '__tests__',
    '.github',
    'examples',
    'example',
  ]);
  const REMOVE_FILES = new Set([
    'README.md',
    'CHANGELOG.md',
    'LICENSE.md',
    'CONTRIBUTING.md',
    'tsconfig.json',
    '.npmignore',
    '.eslintrc',
    '.prettierrc',
    '.editorconfig',
  ]);
  const REMOVE_EXTS = ['.d.ts', '.d.ts.map', '.js.map', '.mjs.map', '.ts.map', '.d.mts', '.d.mts.map', '.d.cts', '.d.cts.map', '.cjs.map'];

  function walk(d) {
    if (!existsSync(d)) return;
    let entries;
    try {
      entries = readdirSync(d);
    } catch {
      return;
    }

    for (const entry of entries) {
      const full = join(d, entry);
      let stat;
      try {
        stat = lstatSync(full);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        if (REMOVE_DIRS.has(entry)) {
          try {
            rmSync(full, { recursive: true, force: true });
          } catch {
            // 忽略
          }
        } else if (entry === 'docs') {
          // 特殊处理 docs 目录：只保留 reference/templates 子目录
          walkDocsDir(full);
        } else {
          walk(full);
        }
      } else if (stat.isFile()) {
        if (REMOVE_FILES.has(entry) || REMOVE_EXTS.some((e) => entry.endsWith(e))) {
          try {
            rmSync(full, { force: true });
          } catch {
            // 忽略
          }
        }
      }
    }
  }

  // 特殊处理 docs 目录：只保留 reference/templates 子目录
  function walkDocsDir(docsDir) {
    if (!existsSync(docsDir)) return;
    let entries;
    try {
      entries = readdirSync(docsDir);
    } catch {
      return;
    }

    for (const entry of entries) {
      const full = join(docsDir, entry);
      let stat;
      try {
        stat = lstatSync(full);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        if (entry === 'reference') {
          // 保留 reference 目录，继续处理其子目录
          walkReferenceDir(full);
        } else {
          // 删除其他目录（如 zh-CN, tools, automation 等）
          try {
            rmSync(full, { recursive: true, force: true });
            console.log(`   🗑️  删除 docs/${entry} 目录`);
          } catch {
            // 忽略
          }
        }
      } else {
        // 删除 docs 根目录下的文件
        try {
          rmSync(full, { force: true });
        } catch {
          // 忽略
        }
      }
    }
  }

  // 处理 reference 目录：只保留 templates 子目录
  function walkReferenceDir(refDir) {
    if (!existsSync(refDir)) return;
    let entries;
    try {
      entries = readdirSync(refDir);
    } catch {
      return;
    }

    for (const entry of entries) {
      const full = join(refDir, entry);
      let stat;
      try {
        stat = lstatSync(full);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        if (entry === 'templates') {
          // 保留 templates 目录，清理其中的非必要文件
          walkTemplatesDir(full);
        } else {
          // 删除其他目录
          try {
            rmSync(full, { recursive: true, force: true });
            console.log(`   🗑️  删除 docs/reference/${entry} 目录`);
          } catch {
            // 忽略
          }
        }
      } else {
        // 删除 reference 根目录下的文件
        try {
          rmSync(full, { force: true });
        } catch {
          // 忽略
        }
      }
    }
  }

  // 处理 templates 目录：保留所有 .md 模板文件
  function walkTemplatesDir(templatesDir) {
    if (!existsSync(templatesDir)) return;
    console.log(`   ✅ 保留 docs/reference/templates 目录`);
    // 不删除 templates 目录中的任何文件，它们都是运行时需要的模板
  }

  walk(dir);
}

/**
 * 修复已知损坏的模块
 * 某些包的转译 CJS 输出存在 Node.js 22+ ESM 互操作问题
 */
function patchBrokenModules(nodeModulesDir) {
  let patchCount = 0;

  // info node-domexception@1.0.0: 转译后的 index.js 导致 module.exports = undefined
  // Node.js 18+ 内置 DOMException，使用简单的 shim 即可
  const domexceptionPath = join(nodeModulesDir, 'node-domexception', 'index.js');
  if (existsSync(domexceptionPath)) {
    const shimContent = `'use strict';
// Shim: the original transpiled file sets module.exports = exports.default
// (which is undefined), causing TypeError in Node.js 22+ ESM interop.
// Node.js 18+ has DOMException as a built-in global.
const dom = globalThis.DOMException ||
  class DOMException extends Error {
    constructor(msg, name) { super(msg); this.name = name || 'Error'; }
  };
module.exports = dom;
module.exports.DOMException = dom;
module.exports.default = dom;
`;
    writeFileSync(domexceptionPath, shimContent, 'utf-8');
    patchCount++;
    console.log('   🩹 修复 node-domexception');
  }

  // info lru-cache CJS/ESM 互操作修复
  // 多个版本的 lru-cache 可能存在于输出树中
  // 旧版 CJS (v5, v6) 通过 module.exports = LRUCache 导出，没有命名导出
  // 在 Node.js 22+ ESM 互操作中会失败
  function patchAllLruCacheInstances(rootDir) {
    let lruCount = 0;
    const stack = [rootDir];
    while (stack.length > 0) {
      const dir = stack.pop();
      let entries;
      try { entries = readdirSync(normWin(dir)); } catch { continue; }
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        let isDirectory;
        try {
          const stat = lstatSync(normWin(fullPath));
          isDirectory = stat.isDirectory();
        } catch { continue; }

        if (!isDirectory) continue;

        if (entry === 'lru-cache') {
          const pkgPath = join(fullPath, 'package.json');
          if (!existsSync(normWin(pkgPath))) { stack.push(fullPath); continue; }
          let pkg = null;
          try {
            pkg = JSON.parse(readFileSync(normWin(pkgPath), 'utf-8'));
            if (pkg.type === 'module') continue; // ESM 版本已有命名导出
            const mainFile = pkg.main || 'index.js';
            const entryFile = join(fullPath, mainFile);
            if (!existsSync(normWin(entryFile))) continue;
            const original = readFileSync(normWin(entryFile), 'utf-8');
            if (!original.includes('exports.LRUCache')) {
              const patched = [
                original,
                '',
                '// YuanX patch: add LRUCache named export for Node.js 22+ ESM interop',
                'if (typeof module.exports === "function" && !module.exports.LRUCache) {',
                '  module.exports.LRUCache = module.exports;',
                '}',
                '',
              ].join('\n');
              writeFileSync(normWin(entryFile), patched, 'utf-8');
              lruCount++;
              console.log(`   🩹 修复 lru-cache CJS (v${pkg.version})`);
            }
          } catch { /* ignore */ }

          // info lru-cache v7 ESM 入口只导出 default，添加命名导出
          if (pkg) {
            const moduleFile = typeof pkg.module === 'string' ? pkg.module : null;
            if (moduleFile) {
              const esmEntry = join(fullPath, moduleFile);
              if (existsSync(normWin(esmEntry))) {
                const esmOriginal = readFileSync(normWin(esmEntry), 'utf-8');
                if (
                  esmOriginal.includes('export default LRUCache') &&
                  !esmOriginal.includes('export { LRUCache')
                ) {
                  const esmPatched = [esmOriginal, '', 'export { LRUCache }', ''].join('\n');
                  writeFileSync(normWin(esmEntry), esmPatched, 'utf-8');
                  lruCount++;
                  console.log(`   🩹 修复 lru-cache ESM (v${pkg.version})`);
                }
              }
            }
          }
        } else {
          stack.push(fullPath);
        }
      }
    }
    return lruCount;
  }

  const lruPatched = patchAllLruCacheInstances(nodeModulesDir);
  patchCount += lruPatched;

  if (patchCount > 0) {
    console.log(`   ✅ 修复了 ${patchCount} 个模块`);
  }
}

/**
 * 查找目录中所有匹配的文件
 */
function findFilesByName(rootDir, matcher) {
  const matches = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (entry.isFile() && matcher.test(entry.name)) {
        matches.push(fullPath);
      }
    }
  }
  return matches;
}

/**
 * 补丁打包运行时
 * - workspace 命令运行器：添加 windowsHide: true
 * - PTY 启动器：添加 windowsHide: true + Windows 禁用 PTY
 * - 浏览器工具提示：允许瞬态错误重试
 */
function patchBundledRuntime(outputDir) {
  // OpenClaw 4.23 重构了代码结构：
  // - workspace spawn 逻辑移到 exec-*.js，且已内置 windowsHide
  // - PTY 逻辑移到 supervisor-*.js（spawn 签名变为 preparedSpawn.*）
  // - bash 工具逻辑移到 bash-tools-*.js（usePty 和 approval pty）
  // 补丁 target 正则需要匹配新的文件名模式

  const replacePatches = [
    {
      // OpenClaw 4.23 已通过 resolveChildProcessInvocation 内置 windowsHide
      // 此补丁仅作为安全兜底：确保 spawn 调用包含 windowsHide
      label: 'workspace command runner windowsHide',
      target: () => findFilesByName(join(outputDir, 'dist'), /^exec-.*\.js$/).find((f) => {
        try { return readFileSync(f, 'utf8').includes('spawn(invocation.command, invocation.args'); } catch { return false; }
      }),
      search: `\tconst child = spawn(invocation.command, invocation.args, {
\t\tstdio,
\t\tcwd,
\t\tenv: resolvedEnv,
\t\twindowsHide: invocation.windowsHide,
\t\twindowsVerbatimArguments: invocation.windowsVerbatimArguments,
\t\t...shouldSpawnWithShell({
\t\t\tresolvedCommand: invocation.command,
\t\t\tplatform: process$1.platform
\t\t}) ? { shell: true } : {}
\t});`,
      replace: `\tconst child = spawn(invocation.command, invocation.args, {
\t\tstdio,
\t\tcwd,
\t\tenv: resolvedEnv,
\t\twindowsHide: true,
\t\twindowsVerbatimArguments: invocation.windowsVerbatimArguments,
\t\t...shouldSpawnWithShell({
\t\t\tresolvedCommand: invocation.command,
\t\t\tplatform: process$1.platform
\t\t}) ? { shell: true } : {}
\t});`,
    },
  ];

  let count = 0;
  for (const patch of replacePatches) {
    const target = patch.target();
    if (!target || !existsSync(target)) {
      console.log(`   ⚠️  跳过补丁 ${patch.label}: 目标文件未找到`);
      continue;
    }

    const current = readFileSync(target, 'utf8');
    if (!current.includes(patch.search)) {
      console.log(`   ⚠️  跳过补丁 ${patch.label}: 预期源码片段未找到`);
      continue;
    }

    const next = current.replace(patch.search, patch.replace);
    if (next !== current) {
      writeFileSync(target, next, 'utf8');
      count++;
    }
  }

  if (count > 0) {
    console.log(`   🩹 补丁了 ${count} 个运行时 spawn 站点`);
  }

  // PTY 补丁
  // OpenClaw 4.23 将 PTY spawn 逻辑移到 supervisor-*.js，bash 工具逻辑移到 bash-tools-*.js
  const ptyTargets = findFilesByName(
    join(outputDir, 'dist'),
    /^(supervisor|bash-tools)-.*\.js$/,
  );
  const ptyPatches = [
    {
      // PTY spawn 在 supervisor-*.js 中，变量名从 params.* 变为 preparedSpawn.*
      label: 'pty launcher windowsHide',
      search: `\tconst pty = spawn(preparedSpawn.command, preparedSpawn.args, {
\t\tcwd: params.cwd,
\t\tenv: preparedSpawn.env ? toStringEnv(preparedSpawn.env) : void 0,
\t\tname: params.name ?? process.env.TERM ?? "xterm-256color",
\t\tcols: params.cols ?? 120,
\t\trows: params.rows ?? 30
\t});`,
      replace: `\tconst pty = spawn(preparedSpawn.command, preparedSpawn.args, {
\t\tcwd: params.cwd,
\t\tenv: preparedSpawn.env ? toStringEnv(preparedSpawn.env) : void 0,
\t\tname: params.name ?? process.env.TERM ?? "xterm-256color",
\t\tcols: params.cols ?? 120,
\t\trows: params.rows ?? 30,
\t\twindowsHide: true
\t});`,
    },
    {
      label: 'disable pty on windows',
      search: `\t\t\tconst usePty = params.pty === true && !sandbox;`,
      replace: `\t\t\tconst usePty = params.pty === true && !sandbox && process.platform !== "win32";`,
    },
    {
      label: 'disable approval pty on windows',
      search: `\t\t\t\t\tpty: params.pty === true && !sandbox,`,
      replace: `\t\t\t\t\tpty: params.pty === true && !sandbox && process.platform !== "win32",`,
    },
  ];

  let ptyCount = 0;
  for (const patch of ptyPatches) {
    let matchedAny = false;
    for (const target of ptyTargets) {
      const current = readFileSync(target, 'utf8');
      if (!current.includes(patch.search)) continue;
      matchedAny = true;
      const next = current.replaceAll(patch.search, patch.replace);
      if (next !== current) {
        writeFileSync(target, next, 'utf8');
        ptyCount++;
      }
    }
    if (!matchedAny) {
      console.log(`   ⚠️  跳过补丁 ${patch.label}: 预期源码片段未找到`);
    }
  }

  if (ptyCount > 0) {
    console.log(`   🩹 补丁了 ${ptyCount} 个 PTY 站点`);
  }

  // 浏览器工具提示补丁
  const ORIGINAL_HINT =
    'Do NOT retry the browser tool \u2014 it will keep failing. Use an alternative approach or inform the user that the browser is currently unavailable.';
  const PATCHED_HINT =
    'If this was a transient error (timeout, network), you may retry once. If the same error persists after retry, try an alternative approach and let the user know.';
  const ORIGINAL_SHORT = 'Do NOT retry the browser tool.';
  const PATCHED_SHORT = 'You may retry once if this was a transient error.';

  const distDir = join(outputDir, 'dist');
  let hintCount = 0;
  if (existsSync(distDir)) {
    for (const file of readdirSync(distDir)) {
      if (!file.endsWith('.js')) continue;
      const filePath = join(distDir, file);
      try {
        const content = readFileSync(filePath, 'utf8');
        if (!content.includes(ORIGINAL_HINT) && !content.includes(ORIGINAL_SHORT)) continue;
        const patched = content
          .replaceAll(ORIGINAL_HINT, PATCHED_HINT)
          .replaceAll(ORIGINAL_SHORT, PATCHED_SHORT);
        if (patched !== content) {
          writeFileSync(filePath, patched, 'utf8');
          hintCount++;
        }
      } catch { /* skip on error */ }
    }
  }

  if (hintCount > 0) {
    console.log(`   🩹 补丁了 ${hintCount} 个浏览器工具提示，允许瞬态错误重试`);
  }

  const IMAGE_BODY_SEARCH = `const body = {
\t\t\t\t\tprompt: req.prompt,
\t\t\t\t\tn: count,
\t\t\t\t\tsize
\t\t\t\t};`;
  const IMAGE_BODY_REPLACE = `const body = {
\t\t\t\t\tprompt: req.prompt,
\t\t\t\t\tn: count,
\t\t\t\t\tsize,
\t\t\t\t\tresponse_format: "b64_json"
\t\t\t\t};`;

  let imagePatchCount = 0;
  if (existsSync(distDir)) {
    for (const file of readdirSync(distDir)) {
      if (!file.endsWith('.js')) continue;
      const filePath = join(distDir, file);
      try {
        const content = readFileSync(filePath, 'utf8');
        if (!content.includes(IMAGE_BODY_SEARCH)) continue;
        const patched = content.replace(IMAGE_BODY_SEARCH, IMAGE_BODY_REPLACE);
        if (patched !== content) {
          writeFileSync(filePath, patched, 'utf8');
          imagePatchCount++;
        }
      } catch { /* skip on error */ }
    }
  }

  if (imagePatchCount > 0) {
    console.log(`   🩹 补丁了 ${imagePatchCount} 个 OpenAI 图片生成响应格式站点`);
  }
}
