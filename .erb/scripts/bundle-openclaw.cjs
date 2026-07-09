#!/usr/bin/env node

/**
 * bundle-openclaw.cjs
 *
 * 将 openclaw npm 包及其所有依赖（包括传递依赖）打包到 build/openclaw/ 目录，
 * 供 electron-builder 通过 extraResources 复制到 resources/openclaw/。
 *
 * 性能优化：
 *   - 复制时过滤，跳过 .d.ts/.map/test 等无用文件（避免先复制再删除）
 *   - 增量构建：首次全量复制 + 生成 manifest，后续对比 manifest 只复制变化
 *   - 依赖未变化时直接跳过，输出 "up-to-date"
 *   - 使用 --force 强制全量重建
 *
 */

const {
  cpSync, existsSync, mkdirSync, readdirSync, rmSync, realpathSync,
  readFileSync, writeFileSync, statSync,
} = require('fs');
const { join, dirname, basename } = require('path');

const ROOT = join(__dirname, '..', '..');
const OUTPUT = join(ROOT, 'build', 'openclaw');
const NODE_MODULES = join(ROOT, 'node_modules');
const MANIFEST_PATH = join(OUTPUT, '.bundle-manifest.json');

// 是否强制全量重建
const FORCE_REBUILD = process.argv.includes('--force');

// Windows 长路径支持
function normWin(p) {
  if (process.platform !== 'win32') return p;
  if (p.startsWith('\\\\?\\')) return p;
  return '\\\\?\\' + p.replace(/\//g, '\\');
}

// --- 复制时过滤的文件类型 ---

// 跳过的目录名
const SKIP_DIR_NAMES = new Set([
  'test', 'tests', '__tests__', '.github', 'docs', 'examples', 'example',
  'coverage', '.nyc_output', 'node_modules',
]);

// 跳过的文件扩展名
const SKIP_FILE_EXTS = new Set([
  '.d.ts', '.d.ts.map', '.js.map', '.mjs.map', '.ts.map', '.markdown',
  '.ts', '.tsx', '.jsx',
]);

// 跳过的文件名
const SKIP_FILE_NAMES = new Set([
  '.DS_Store', 'README.md', 'CHANGELOG.md', 'LICENSE.md', 'CONTRIBUTING.md',
  'tsconfig.json', '.npmignore', '.eslintrc', '.eslintrc.js', '.eslintrc.cjs',
  '.prettierrc', '.prettierrc.js', '.editorconfig', '.gitignore',
  'Jenkinsfile', 'Makefile', 'Gruntfile.js', 'Gulpfile.js', 'rollup.config.js',
  'webpack.config.js', 'vite.config.js', 'jest.config.js', '.mocharc.js',
  '.mocharc.yml', '.mocharc.json', '.babelrc', '.babelrc.js', '.babelrc.json',
]);

// 跳过的 openclaw 根文件
const OPENCLAW_SKIP_FILES = new Set(['CHANGELOG.md', 'README.md']);

// 跳过的 extensions 中的垃圾扩展名
const JUNK_EXTS = new Set(['.prose', '.ignored_openclaw', '.keep']);

// 已知的大型无用子目录（相对于 OUTPUT）
const LARGE_SKIP_DIRS = new Set([
  'node_modules/pdfjs-dist/legacy',
  'node_modules/pdfjs-dist/types',
  'node_modules/node-llama-cpp/llama',
  'node_modules/koffi/src',
  'node_modules/koffi/vendor',
  'node_modules/koffi/doc',
]);

/**
 * 过滤复制 node_modules 中的单个包
 * 策略：在顶层过滤掉 test/docs/examples 等目录和 .d.ts/.map 等文件，
 * 深层目录直接用 cpSync 批量复制（不逐文件过滤），兼顾速度和体积。
 */
function filteredCopyPackage(src, dest, pkgName) {
  const nSrc = normWin(src);
  const nDest = normWin(dest);

  mkdirSync(nDest, { recursive: true });

  let entries;
  try { entries = readdirSync(nSrc, { withFileTypes: true }); } catch { return; }

  for (const entry of entries) {
    const fullSrc = join(src, entry.name);
    const fullDest = join(dest, entry.name);
    const childRel = `node_modules/${pkgName}/${entry.name}`;

    // 检查是否在大型跳过目录列表中
    if (entry.isDirectory() && LARGE_SKIP_DIRS.has(childRel)) continue;

    if (entry.isDirectory()) {
      // 顶层目录过滤
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      // 深层目录直接批量复制（不逐文件过滤）
      try {
        cpSync(normWin(fullSrc), normWin(fullDest), { recursive: true, dereference: true });
      } catch { /* 忽略 */ }
    } else if (entry.isFile()) {
      // 顶层文件过滤
      if (SKIP_FILE_NAMES.has(entry.name)) continue;
      if ([...SKIP_FILE_EXTS].some(e => entry.name.endsWith(e))) continue;
      try {
        cpSync(normWin(fullSrc), normWin(fullDest));
      } catch { /* 忽略 */ }
    }
  }
}

/**
 * 过滤复制 openclaw extensions 目录
 * extensions 中可能有嵌套的 node_modules 需要过滤
 */
function filteredCopyExtensions(src, dest) {
  const nSrc = normWin(src);
  mkdirSync(normWin(dest), { recursive: true });

  let entries;
  try { entries = readdirSync(nSrc, { withFileTypes: true }); } catch { return; }

  for (const entry of entries) {
    const fullSrc = join(src, entry.name);
    const fullDest = join(dest, entry.name);

    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      if (entry.name === 'node_modules') {
        // 嵌套 node_modules：逐包过滤
        let nmEntries;
        try { nmEntries = readdirSync(normWin(fullSrc), { withFileTypes: true }); } catch { continue; }
        for (const nmEntry of nmEntries) {
          if (nmEntry.name.startsWith('.')) continue;
          const nmPkgSrc = join(fullSrc, nmEntry.name);
          const nmPkgDest = join(fullDest, nmEntry.name);
          if (nmEntry.isDirectory() && !nmEntry.name.startsWith('@')) {
            filteredCopyPackage(nmPkgSrc, nmPkgDest, nmEntry.name);
          } else if (nmEntry.isDirectory()) {
            // scoped package
            try {
              cpSync(normWin(nmPkgSrc), normWin(nmPkgDest), { recursive: true, dereference: true });
            } catch { /* 忽略 */ }
          }
        }
      } else {
        // 非 node_modules 目录：跳过垃圾扩展名文件，保留 .md（运行时内容）
        try {
          cpSync(normWin(fullSrc), normWin(fullDest), { recursive: true, dereference: true });
        } catch { /* 忽略 */ }
      }
    } else if (entry.isFile()) {
      if (JUNK_EXTS.has(entry.name.split('.').pop())) continue;
      if (SKIP_FILE_NAMES.has(entry.name)) continue;
      try {
        cpSync(normWin(fullSrc), normWin(fullDest));
      } catch { /* 忽略 */ }
    }
  }
}

/**
 * 获取目录下 package.json 的最近修改时间
 */
function getPackageMtime(pkgDir) {
  const pj = join(pkgDir, 'package.json');
  try { return statSync(pj).mtimeMs; } catch { return 0; }
}

/**
 * 获取整个目录的最近修改时间（取所有文件中最大的 mtime）
 */
function getDirMaxMtime(dir) {
  let max = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          const mtime = statSync(full).mtimeMs;
          if (mtime > max) max = mtime;
        } catch { /* 忽略 */ }
      }
    }
  }
  return max;
}

/**
 * 给定包的真实路径，找到包含它的 virtual store node_modules 目录
 */
function getVirtualStoreNodeModules(realPkgPath) {
  let dir = realPkgPath;
  while (dir !== dirname(dir)) {
    if (basename(dir) === 'node_modules') return dir;
    dir = dirname(dir);
  }
  return null;
}

/**
 * 列出 virtual store node_modules 目录中的所有包
 */
function listPackages(nodeModulesDir) {
  const result = [];
  const nDir = normWin(nodeModulesDir);
  if (!existsSync(nDir)) return result;
  let entries;
  try { entries = readdirSync(nDir); } catch { return result; }
  for (const entry of entries) {
    if (entry === '.bin' || entry === '.pnpm' || entry.startsWith('.')) continue;
    const entryPath = join(nodeModulesDir, entry);
    if (entry.startsWith('@')) {
      let scopeEntries;
      try { scopeEntries = readdirSync(normWin(entryPath)); } catch { continue; }
      for (const sub of scopeEntries) {
        if (sub.startsWith('.')) continue;
        result.push({ name: `${entry}/${sub}`, fullPath: join(entryPath, sub) });
      }
    } else {
      result.push({ name: entry, fullPath: entryPath });
    }
  }
  return result;
}

// 跳过的包和 scope
const SKIP_PACKAGES = new Set([
  'typescript', 'ts-node', 'eslint', 'prettier', 'jest',
  '@playwright/test', '@discordjs/opus',
]);
const SKIP_SCOPES = ['@types/', '@cloudflare/', '@eslint/', '@typescript-eslint/', '@jest/', '@istanbuljs/'];

/**
 * 读取包的 package.json 中的 dependencies + optionalDependencies
 */
function readDeps(pkgDir) {
  try {
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
    const deps = {};
    Object.assign(deps, pkg.dependencies || {});
    Object.assign(deps, pkg.optionalDependencies || {});
    return Object.keys(deps);
  } catch { return []; }
}

/**
 * 通过 BFS 收集 openclaw 的所有传递依赖
 *
 * npm 扁平化模式：openclaw 直接在 node_modules/openclaw，
 * 所有依赖也在根 node_modules 中。通过读取每个包的 package.json
 * dependencies 递归发现传递依赖。
 *
 * pnpm virtual store 模式：通过 virtual store BFS 遍历发现所有依赖。
 */
function collectDependencies(openclawReal) {
  const collected = new Map();
  let skippedDevCount = 0;

  // 判断是否为 npm 扁平化模式：
  // openclaw 的父目录直接是根 node_modules
  const isNpmFlat = dirname(openclawReal) === NODE_MODULES;

  if (isNpmFlat) {
    console.log('   Using npm flat node_modules mode (dependency tree BFS)');

    // 从 openclaw 的直接依赖开始，递归收集传递依赖
    const queue = readDeps(openclawReal).filter(d => !SKIP_PACKAGES.has(d) && !SKIP_SCOPES.some(s => d.startsWith(s)));
    const visited = new Set(queue);

    for (const dep of queue) {
      const depPath = join(NODE_MODULES, dep);
      if (!existsSync(normWin(depPath))) continue;
      let rp;
      try { rp = realpathSync(depPath); } catch { continue; }
      collected.set(rp, dep);
    }

    let idx = 0;
    while (idx < queue.length) {
      const dep = queue[idx++];
      const depPath = join(NODE_MODULES, dep);
      if (!existsSync(normWin(depPath))) continue;

      const transitiveDeps = readDeps(depPath);
      for (const td of transitiveDeps) {
        if (SKIP_PACKAGES.has(td) || SKIP_SCOPES.some(s => td.startsWith(s))) {
          skippedDevCount++;
          continue;
        }
        if (visited.has(td)) continue;
        visited.add(td);

        const tdPath = join(NODE_MODULES, td);
        if (!existsSync(normWin(tdPath))) continue;
        let rp;
        try { rp = realpathSync(tdPath); } catch { continue; }
        if (collected.has(rp)) continue;
        collected.set(rp, td);
        queue.push(td);
      }
    }
  } else {
    // pnpm virtual store 模式
    console.log('   Using pnpm virtual store mode');
    const queue = [];

    const openclawVirtualNM = getVirtualStoreNodeModules(openclawReal);
    if (!openclawVirtualNM) {
      console.log('❌ Could not determine virtual store for openclaw');
      process.exit(1);
    }

    console.log(`   Virtual store root: ${openclawVirtualNM}`);
    queue.push({ nodeModulesDir: openclawVirtualNM, skipPkg: 'openclaw' });

    while (queue.length > 0) {
      const { nodeModulesDir, skipPkg } = queue.shift();
      const packages = listPackages(nodeModulesDir);
      for (const { name, fullPath } of packages) {
        if (name === skipPkg) continue;
        if (SKIP_PACKAGES.has(name) || SKIP_SCOPES.some(s => name.startsWith(s))) {
          skippedDevCount++;
          continue;
        }
        let rp;
        try { rp = realpathSync(fullPath); } catch { continue; }
        if (collected.has(rp)) continue;
        collected.set(rp, name);
        const depVirtualNM = getVirtualStoreNodeModules(rp);
        if (depVirtualNM && depVirtualNM !== nodeModulesDir) {
          queue.push({ nodeModulesDir: depVirtualNM, skipPkg: name });
        }
      }
    }
  }

  return { collected, skippedDevCount };
}

/**
 * 计算依赖快照
 */
function buildSnapshot(collected) {
  const snapshot = {};
  const copiedNames = new Set();
  for (const [rp, pkgName] of collected) {
    if (copiedNames.has(pkgName)) continue;
    copiedNames.add(pkgName);
    snapshot[pkgName] = {
      realPath: rp,
      mtime: getPackageMtime(rp),
    };
  }
  return snapshot;
}

/**
 * 对比新旧快照
 */
function diffSnapshots(newSnapshot, oldSnapshot) {
  const toCopy = [];
  const toRemove = [];

  for (const [name, info] of Object.entries(newSnapshot)) {
    const old = oldSnapshot[name];
    if (!old || old.realPath !== info.realPath || old.mtime !== info.mtime) {
      toCopy.push(name);
    }
  }

  for (const name of Object.keys(oldSnapshot)) {
    if (!newSnapshot[name]) {
      toRemove.push(name);
    }
  }

  return { toCopy, toRemove };
}

/**
 * 全量复制所有包（使用过滤复制）
 */
function copyAllPackages(collected, outputNodeModules) {
  const copiedNames = new Set();
  let copiedCount = 0;
  let skippedDupes = 0;

  for (const [rp, pkgName] of collected) {
    if (copiedNames.has(pkgName)) {
      skippedDupes++;
      continue;
    }
    copiedNames.add(pkgName);
    const dest = join(outputNodeModules, pkgName);
    try {
      mkdirSync(normWin(dirname(dest)), { recursive: true });
      // 使用过滤复制替代 cpSync
      filteredCopyPackage(rp, dest, pkgName);
      copiedCount++;
      if (copiedCount % 200 === 0) {
        process.stdout.write(`   ... ${copiedCount}/${collected.size}\r`);
      }
    } catch (err) {
      console.log(`   ⚠️  Skipped ${pkgName}: ${err.message}`);
    }
  }
  if (copiedCount > 0) {
    console.log('');
  }

  return { copiedCount, skippedDupes };
}

/**
 * 增量复制变化的包
 */
function copyChangedPackages(newSnapshot, toCopy, toRemove, outputNodeModules) {
  let copiedCount = 0;

  // 删除不再需要的包
  for (const name of toRemove) {
    const dest = join(outputNodeModules, name);
    try {
      rmSync(normWin(dest), { recursive: true, force: true });
    } catch { /* 忽略 */ }
  }

  // 只复制变化的包
  for (const name of toCopy) {
    const info = newSnapshot[name];
    const dest = join(outputNodeModules, name);
    try {
      rmSync(normWin(dest), { recursive: true, force: true });
      mkdirSync(normWin(dirname(dest)), { recursive: true });
      filteredCopyPackage(info.realPath, dest, name);
      copiedCount++;
    } catch (err) {
      console.log(`   ⚠️  Skipped ${name}: ${err.message}`);
    }
  }

  return copiedCount;
}

/**
 * 过滤复制 openclaw 包本身（保留 dist/ 等运行时目录，跳过文档等）
 */
function copyOpenclawPackage(src, dest) {
  const nSrc = normWin(src);
  mkdirSync(normWin(dest), { recursive: true });

  let entries;
  try { entries = readdirSync(nSrc, { withFileTypes: true }); } catch { return; }

  for (const entry of entries) {
    if (OPENCLAW_SKIP_FILES.has(entry.name)) continue;

    const fullSrc = join(src, entry.name);
    const fullDest = join(dest, entry.name);

    if (entry.isDirectory()) {
      if (entry.name === 'extensions') {
        // extensions 目录：保留运行时文件，过滤垃圾
        filteredCopyExtensions(fullSrc, fullDest);
      } else if (entry.name === 'node_modules') {
        // openclaw 根目录的 node_modules 由主流程的依赖复制处理
        continue;
      } else {
        // dist/、docs/ 等目录保留（docs 包含 prompt 模板等运行时内容）
        try {
          cpSync(normWin(fullSrc), normWin(fullDest), { recursive: true, dereference: true });
        } catch { /* 忽略 */ }
      }
    } else {
      try {
        cpSync(normWin(fullSrc), normWin(fullDest));
      } catch { /* 忽略 */ }
    }
  }
}

// --- 补丁逻辑 ---

function patchBrokenModules(nodeModulesDir) {
  const rewritePatches = {
    'node-domexception/index.js': [
      `'use strict';`,
      `// Shim: 原始转译文件设置 module.exports = exports.default（undefined），`,
      `// 在 Node.js 22+ ESM interop 中导致 TypeError。`,
      `// Node.js 18+ 内置 DOMException 全局变量，使用简单 shim 替代。`,
      `const dom = globalThis.DOMException ||`,
      `  class DOMException extends Error {`,
      `    constructor(msg, name) { super(msg); this.name = name || 'Error'; }`,
      `  };`,
      `module.exports = dom;`,
      `module.exports.DOMException = dom;`,
      `module.exports.default = dom;`,
    ].join('\n'),
  };

  const replacePatches = [
    {
      rel: '@mariozechner/pi-coding-agent/dist/core/bash-executor.js',
      search: `        const child = spawn(shell, [...args, command], {
            detached: true,
            env: getShellEnv(),
            stdio: ["ignore", "pipe", "pipe"],
        });`,
      replace: `        const child = spawn(shell, [...args, command], {
            detached: true,
            env: getShellEnv(),
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true,
        });`,
    },
    {
      rel: '@mariozechner/pi-coding-agent/dist/core/exec.js',
      search: `        const proc = spawn(command, args, {
            cwd,
            shell: false,
            stdio: ["ignore", "pipe", "pipe"],
        });`,
      replace: `        const proc = spawn(command, args, {
            cwd,
            shell: false,
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true,
        });`,
    },
  ];

  let count = 0;
  for (const [rel, content] of Object.entries(rewritePatches)) {
    const target = join(nodeModulesDir, rel);
    if (existsSync(normWin(target))) {
      writeFileSync(normWin(target), content + '\n', 'utf8');
      count++;
    }
  }
  for (const { rel, search, replace } of replacePatches) {
    const target = join(nodeModulesDir, rel);
    if (!existsSync(normWin(target))) continue;
    const current = readFileSync(normWin(target), 'utf8');
    if (!current.includes(search)) {
      console.log(`   ⚠️  Skipped patch for ${rel}: expected source snippet not found`);
      continue;
    }
    const next = current.replace(search, replace);
    if (next !== current) {
      writeFileSync(normWin(target), next, 'utf8');
      count++;
    }
  }
  if (count > 0) {
    console.log(`   🩹 Patched ${count} broken module(s) in node_modules`);
  }
}

// ====== 主流程 ======

console.log('📦 Bundling openclaw for electron-builder...');

// 1. 解析 openclaw 真实路径
const openclawLink = join(NODE_MODULES, 'openclaw');
if (!existsSync(openclawLink)) {
  console.log('❌ node_modules/openclaw not found. Run npm install first.');
  process.exit(1);
}

const openclawReal = realpathSync(openclawLink);
console.log(`   openclaw resolved: ${openclawReal}`);

// 2. 收集依赖（快速：只遍历 package.json）
const { collected, skippedDevCount } = collectDependencies(openclawReal);
const newSnapshot = buildSnapshot(collected);

console.log(`   Found ${Object.keys(newSnapshot).length} packages (direct + transitive)`);
console.log(`   Skipped ${skippedDevCount} dev-only package references`);

// 3. 检查是否可以增量构建
const hasExisting = existsSync(OUTPUT)
  && existsSync(join(OUTPUT, 'node_modules'))
  && existsSync(MANIFEST_PATH);

let isIncremental = false;
let oldSnapshot = {};

if (hasExisting && !FORCE_REBUILD) {
  try {
    oldSnapshot = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')).packages;
    const { toCopy, toRemove } = diffSnapshots(newSnapshot, oldSnapshot);

    if (toCopy.length === 0 && toRemove.length === 0) {
      console.log('');
      console.log('✅ Bundle up-to-date (no changes detected). Use --force to rebuild.');
      process.exit(0);
    }

    isIncremental = true;
    console.log('');
    console.log(`⚡ Incremental build: ${toCopy.length} changed, ${toRemove.length} removed`);

    const outputNodeModules = join(OUTPUT, 'node_modules');
    const copiedCount = copyChangedPackages(newSnapshot, toCopy, toRemove, outputNodeModules);
    console.log(`   Updated ${copiedCount} package(s)`);

  } catch {
    isIncremental = false;
  }
}

// 4. 全量构建
if (!isIncremental) {
  console.log('');
  if (FORCE_REBUILD) {
    console.log('🔄 Forced full rebuild (with filtered copy)...');
  } else {
    console.log('🔨 Full build (with filtered copy)...');
  }

  // 清理并创建输出目录
  if (existsSync(normWin(OUTPUT))) {
    rmSync(normWin(OUTPUT), { recursive: true, force: true });
  }
  mkdirSync(normWin(OUTPUT), { recursive: true });

  // 复制 openclaw 包本身（过滤文档等）
  console.log('   Copying openclaw package...');
  copyOpenclawPackage(openclawReal, OUTPUT);

  // 复制所有依赖（使用过滤复制）
  const outputNodeModules = join(OUTPUT, 'node_modules');
  mkdirSync(normWin(outputNodeModules), { recursive: true });

  const { copiedCount, skippedDupes } = copyAllPackages(collected, outputNodeModules);
  console.log(`   Copied ${copiedCount} packages, skipped ${skippedDupes} duplicates`);
}

// 5. 补丁（每次都执行，确保补丁始终生效）
const outputNodeModules = join(OUTPUT, 'node_modules');
if (existsSync(normWin(outputNodeModules))) {
  patchBrokenModules(outputNodeModules);
}

// 6. 写入 manifest
const openclawMtime = getDirMaxMtime(openclawReal);
const manifest = {
  version: 1,
  openclawPath: openclawReal,
  openclawMtime,
  timestamp: Date.now(),
  packages: newSnapshot,
};
writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');

// 7. 验证 bundle
const entryExists = existsSync(join(OUTPUT, 'openclaw.mjs'));
const distExists = existsSync(join(OUTPUT, 'dist', 'entry.js'));

console.log('');
console.log(`✅ Bundle complete: ${OUTPUT}`);
console.log(`   Total packages: ${Object.keys(newSnapshot).length}`);
console.log(`   Mode: ${isIncremental ? 'incremental' : 'full (filtered copy)'}`);
console.log(`   openclaw.mjs: ${entryExists ? '✓' : '✗'}`);
console.log(`   dist/entry.js: ${distExists ? '✓' : '✗'}`);

if (!entryExists && !distExists) {
  console.log('❌ Bundle verification failed!');
  process.exit(1);
}
