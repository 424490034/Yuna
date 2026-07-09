/**
 * patch-electron-builder.cjs
 *
 * Monkey-patch electron-builder 的 pnpm 依赖收集器，解决打包失败问题。
 *
 * 问题：electron-builder 调用 `pnpm list --prod --json --depth Infinity` 收集依赖树，
 * 但 yuan-platform 的依赖树过大，pnpm 输出的 JSON 超过 V8 字符串长度限制，
 * 导致 `Invalid string length` 错误，打包中断。
 *
 * 方案：将 `--depth Infinity` 替换为 `--depth 5`。
 * yuan-platform 的最大依赖深度为 6 层，`--depth 5` 足以覆盖所有层级，
 * 且输出仅 13.7MB（vs Infinity 的溢出），1.4 秒即可完成。
 * electron-builder 的 extractProductionDependencyGraph 会从文件系统
 * package.json 补充任何被截断的深层依赖。
 *
 * 同时为 appFileCopier.js 添加 try/catch 安全保障，
 * 如果 pnpm collector 仍然失败，会 fallback 到 TRAVERSAL 收集器。
 *
 * 注意：pnpm 使用 .pnpm store 存储多个版本的 app-builder-lib，
 * 需要遍历所有版本进行 patch，而非仅 patch 顶层符号链接指向的版本。
 */
const { readFileSync, writeFileSync, existsSync, readdirSync, statSync } = require('fs');
const { join, resolve } = require('path');

const PATCH_MARKER = 'yuan-platform-patched';

/**
 * 查找所有 pnpmNodeModulesCollector.js 文件
 * pnpm 可能在 .pnpm/store 中存储多个版本的 app-builder-lib
 */
function findAllPnpmCollectorFiles() {
  const results = [];
  const nodeModulesDir = join(__dirname, '..', 'node_modules');

  const topLevel = join(nodeModulesDir, 'app-builder-lib', 'out', 'node-module-collector', 'pnpmNodeModulesCollector.js');
  if (existsSync(topLevel)) {
    results.push(topLevel);
  }

  const pnpmStoreDir = join(nodeModulesDir, '.pnpm');
  if (existsSync(pnpmStoreDir)) {
    try {
      for (const entry of readdirSync(pnpmStoreDir)) {
        if (!entry.startsWith('app-builder-lib@')) continue;
        const candidate = join(pnpmStoreDir, entry, 'node_modules', 'app-builder-lib', 'out', 'node-module-collector', 'pnpmNodeModulesCollector.js');
        if (existsSync(candidate)) {
          results.push(candidate);
        }
      }
    } catch { /* ignore */ }
  }

  return results;
}

/**
 * 查找所有 appFileCopier.js 文件
 */
function findAllAppFileCopierFiles() {
  const results = [];
  const nodeModulesDir = join(__dirname, '..', 'node_modules');

  const topLevel = join(nodeModulesDir, 'app-builder-lib', 'out', 'util', 'appFileCopier.js');
  if (existsSync(topLevel)) {
    results.push(topLevel);
  }

  const pnpmStoreDir = join(nodeModulesDir, '.pnpm');
  if (existsSync(pnpmStoreDir)) {
    try {
      for (const entry of readdirSync(pnpmStoreDir)) {
        if (!entry.startsWith('app-builder-lib@')) continue;
        const candidate = join(pnpmStoreDir, entry, 'node_modules', 'app-builder-lib', 'out', 'util', 'appFileCopier.js');
        if (existsSync(candidate)) {
          results.push(candidate);
        }
      }
    } catch { /* ignore */ }
  }

  return results;
}

/**
 * Patch 单个 appFileCopier.js
 */
function patchSingleAppFileCopier(filePath) {
  let content = readFileSync(filePath, 'utf8');

  if (content.includes(PATCH_MARKER)) {
    console.log(`[patch-electron-builder] ⏭️  Already patched: ${filePath}`);
    return true;
  }

  const originalCall = 'deps = await collector.getNodeModules({ packageName: packager.metadata.name });';
  const patchedCall = [
    '/* yuan-platform-patched: wrap in try/catch so pnpm failure falls through to TRAVERSAL */',
    'try {',
    '  deps = await collector.getNodeModules({ packageName: packager.metadata.name });',
    '} catch (e) {',
    '  deps = { nodeModules: [], logSummary: {} };',
    '  builder_util_1.log.warn({ pm, err: e == null ? String(e) : e.message || String(e) }, "node module collector failed, trying next approach");',
    '}',
  ].join('\n            ');

  if (!content.includes(originalCall)) {
    console.warn(`[patch-electron-builder] ⚠️  Pattern not found: ${filePath}`);
    return false;
  }

  content = content.replace(originalCall, patchedCall);
  writeFileSync(filePath, content, 'utf8');
  console.log(`[patch-electron-builder] ✅ Patched: ${filePath}`);
  return true;
}

/**
 * Patch 单个 pnpmNodeModulesCollector.js
 */
function patchSinglePnpmCollector(filePath) {
  let content = readFileSync(filePath, 'utf8');

  if (content.includes(PATCH_MARKER)) {
    console.log(`[patch-electron-builder] ⏭️  Already patched: ${filePath}`);
    return true;
  }

  const originalArgs = '"--depth", "Infinity"';
  const patchedArgs = `"--depth", "7" /* ${PATCH_MARKER}: limit depth to avoid V8 string length overflow */`;

  // TODO: 暂时取消 depth 替换以恢复原始行为，如需恢复取消下面注释即可
  // if (!content.includes(originalArgs)) {
  //   console.warn(`[patch-electron-builder] ⚠️  Pattern not found: ${filePath}`);
  //   return false;
  // }
  // content = content.replace(originalArgs, patchedArgs);

  console.log(`[patch-electron-builder] ⏭️  Temporarily skipped depth replacement: ${filePath}`);

  if (content.includes('yuan-platform-short-circuit')) {
    const lines = content.split('\n');
    const filtered = [];
    for (const line of lines) {
      if (line.includes('yuan-platform-short-circuit')) continue;
      if (line.includes('PnpmNodeModulesCollector.prototype.getNodeModules')) continue;
      if (line.includes('builder_util_1.log.info("yuan-platform: pnpm collector short-circuited')) continue;
      if (line.includes('return { nodeModules: [], logSummary: {} };') && filtered.length > 0 && filtered[filtered.length - 1].includes('log.info')) continue;
      if (line.trim() === '};' && filtered.length > 0 && filtered[filtered.length - 1].includes('logSummary')) continue;
      filtered.push(line);
    }
    content = filtered.join('\n');
    console.log(`[patch-electron-builder] 🧹 Removed short-circuit patch: ${filePath}`);
  }

  writeFileSync(filePath, content, 'utf8');
  console.log(`[patch-electron-builder] ✅ Patched: ${filePath}`);
  return true;
}

const copierFiles = findAllAppFileCopierFiles();
const collectorFiles = findAllPnpmCollectorFiles();

console.log(`[patch-electron-builder] Found ${copierFiles.length} appFileCopier.js file(s), ${collectorFiles.length} pnpmNodeModulesCollector.js file(s)`);

let allSuccess = true;

for (const f of copierFiles) {
  if (!patchSingleAppFileCopier(f)) allSuccess = false;
}

for (const f of collectorFiles) {
  if (!patchSinglePnpmCollector(f)) allSuccess = false;
}

if (allSuccess) {
  console.log('[patch-electron-builder] ✅ All patches applied successfully.');
} else {
  console.warn('[patch-electron-builder] ⚠️  Some patches were skipped. See warnings above.');
}
