/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * after-pack.cjs
 *
 * electron-builder afterPack hook.
 *
 * Problem: electron-builder respects .gitignore when copying extraResources.
 * Since .gitignore contains "node_modules/", the openclaw bundle's
 * node_modules directory is silently skipped during the extraResources copy.
 *
 * Solution: This hook runs AFTER electron-builder finishes packing. It manually
 * copies build/openclaw/node_modules/ into the output resources directory,
 * bypassing electron-builder's glob filtering entirely.
 *
 * Additionally it performs two rounds of cleanup:
 *   1. General cleanup — removes dev artifacts (type defs, source maps, docs,
 *      test dirs) from both the openclaw root and its node_modules.
 *   2. Platform-specific cleanup — strips native binaries for non-target
 *      platforms (koffi multi-platform prebuilds, @napi-rs/canvas, @img/sharp,
 *      @mariozechner/clipboard).
 *
 * Plugin bundling: OpenClaw plugins are bundled directly from node_modules
 * in this hook, not from pre-generated build/openclaw-plugins/. This ensures
 * correct dependency resolution and smaller output size.
 */

const { cpSync, existsSync, readdirSync, rmSync, statSync, mkdirSync, realpathSync, readFileSync, writeFileSync } = require('fs');
const { join, dirname, basename } = require('path');
const { ELECTRON_MAIN_RUNTIME_PACKAGES } = require('./openclaw-bundle-config.mjs');

// On Windows, paths in pnpm's virtual store can exceed the default MAX_PATH
// limit (260 chars). Node.js 18.17+ respects the system LongPathsEnabled
// registry key, but as a safety net we normalize paths to use the \\?\ prefix
// on Windows, which bypasses the limit unconditionally.
function normWin(p) {
  if (process.platform !== 'win32') return p;
  if (p.startsWith('\\\\?\\')) return p;
  return '\\\\?\\' + p.replace(/\//g, '\\');
}

// ── Arch helpers ─────────────────────────────────────────────────────────────
// electron-builder Arch enum: 0=ia32, 1=x64, 2=armv7l, 3=arm64, 4=universal
const ARCH_MAP = { 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' };

function resolveArch(archEnum) {
  return ARCH_MAP[archEnum] || 'x64';
}

function baseArch(rawArch) {
  const dash = rawArch.indexOf('-');
  return dash > 0 ? rawArch.slice(0, dash) : rawArch;
}

function matchesTargetArch(pkgArch, targetArch) {
  if (targetArch === 'universal') {
    return pkgArch === 'x64' || pkgArch === 'arm64' || pkgArch === 'universal';
  }
  return pkgArch === targetArch || pkgArch === 'universal';
}

function cleanupNodeModulesRuntimeJunk(nodeModulesDir, platform, arch) {
  let removed = 0;

  const nodeWavDir = join(nodeModulesDir, 'node-wav');
  for (const name of ['x.json', 'x.js', 'x.js~', 'file.wav']) {
    try {
      const target = join(nodeWavDir, name);
      if (existsSync(target)) {
        rmSync(target, { recursive: true, force: true });
        removed++;
      }
    } catch { /* */ }
  }

  const treeSitterBashDir = join(nodeModulesDir, 'tree-sitter-bash');
  const treeSitterSrc = join(treeSitterBashDir, 'src');
  for (const name of ['parser.c', 'scanner.c', 'grammar.json', 'tree_sitter']) {
    try {
      const target = join(treeSitterSrc, name);
      if (existsSync(target)) {
        rmSync(target, { recursive: true, force: true });
        removed++;
      }
    } catch { /* */ }
  }

  const prebuildsDir = join(treeSitterBashDir, 'prebuilds');
  if (existsSync(prebuildsDir)) {
    for (const entry of readdirSync(prebuildsDir)) {
      const [entryPlatform, ...entryArchParts] = entry.split('-');
      const entryArch = baseArch(entryArchParts.join('-'));
      if (entryPlatform === platform && matchesTargetArch(entryArch, arch)) continue;
      try {
        rmSync(join(prebuildsDir, entry), { recursive: true, force: true });
        removed++;
      } catch { /* */ }
    }
  }

  // onnxruntime-node 内置多平台/多架构原生二进制（bin/napi-v{N}/{platform}/{arch}），
  // 其 binding.js 按 process.platform/arch 动态 require；仅保留目标平台与架构即可，
  // 剥离其余可单包精简上百 MB。目标平台下缺目标架构目录时（如 darwin 无 x64 绑定）跳过，避免误删。
  const onnxBinRoot = join(nodeModulesDir, 'onnxruntime-node', 'bin');
  if (existsSync(onnxBinRoot)) {
    const keepArchs = arch === 'universal' ? new Set(['x64', 'arm64']) : new Set([arch]);
    for (const napiEntry of readdirSync(onnxBinRoot, { withFileTypes: true })) {
      if (!napiEntry.isDirectory()) continue;
      const napiDir = join(onnxBinRoot, napiEntry.name);
      const targetPlatformDir = join(napiDir, platform);
      const hasTargetArch =
        existsSync(targetPlatformDir) &&
        readdirSync(targetPlatformDir, { withFileTypes: true }).some(
          (e) => e.isDirectory() && keepArchs.has(e.name),
        );
      if (!hasTargetArch) continue;
      for (const platEntry of readdirSync(napiDir, { withFileTypes: true })) {
        if (!platEntry.isDirectory()) continue;
        const platDir = join(napiDir, platEntry.name);
        if (platEntry.name !== platform) {
          try { rmSync(platDir, { recursive: true, force: true }); removed++; } catch { /* */ }
          continue;
        }
        for (const archEntry of readdirSync(platDir, { withFileTypes: true })) {
          if (!archEntry.isDirectory() || keepArchs.has(archEntry.name)) continue;
          try { rmSync(join(platDir, archEntry.name), { recursive: true, force: true }); removed++; } catch { /* */ }
        }
      }
    }
  }

  // node-pty 预编译产物同时带多平台架构（prebuilds/{platform}-{arch}），仅保留目标平台-架构
  const ptyPrebuilds = join(nodeModulesDir, 'node-pty', 'prebuilds');
  if (existsSync(ptyPrebuilds)) {
    const keepPtys = new Set();
    if (arch === 'universal') {
      keepPtys.add(`${platform}-x64`);
      keepPtys.add(`${platform}-arm64`);
    } else {
      keepPtys.add(`${platform}-${arch}`);
    }
    for (const entry of readdirSync(ptyPrebuilds)) {
      if (keepPtys.has(entry)) continue;
      try { rmSync(join(ptyPrebuilds, entry), { recursive: true, force: true }); removed++; } catch { /* */ }
    }
  }

  return removed;
}

function cleanupKnownRuntimeJunk(rootDir, platform, arch) {
  let removed = 0;
  const stack = [rootDir];

  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try { entries = readdirSync(normWin(dir), { withFileTypes: true }); } catch { continue; }

    if (basename(dir) === 'node_modules') {
      removed += cleanupNodeModulesRuntimeJunk(dir, platform, arch);
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      stack.push(join(dir, entry.name));
    }
  }

  return removed;
}

// ── General cleanup ──────────────────────────────────────────────────────────
// 运行时无关文件清理规则（复制过滤与目录清理共用，保证最终产物状态一致）
const REMOVE_DIRS = new Set([
  'test', 'tests', '__tests__', '.github', 'examples', 'example',
]);
const REMOVE_FILE_EXTS = ['.d.ts', '.d.ts.map', '.js.map', '.mjs.map', '.ts.map', '.markdown'];
const REMOVE_FILE_NAMES = new Set([
  '.DS_Store', 'README.md', 'CHANGELOG.md', 'LICENSE.md', 'CONTRIBUTING.md',
  'tsconfig.json', '.npmignore', '.eslintrc', '.prettierrc', '.editorconfig',
]);

// cpSync 过滤器：复制阶段直接跳过运行时无关文件
// 与 cleanupUnnecessaryFiles 规则完全一致，省去「全量写入再删除」的双倍 I/O
function runtimeCopyFilter(src) {
  const base = basename(src);
  let isDir = false;
  try {
    isDir = statSync(src).isDirectory();
  } catch {
    return false;
  }
  if (isDir) {
    return !REMOVE_DIRS.has(base);
  }
  if (REMOVE_FILE_NAMES.has(base)) return false;
  return !REMOVE_FILE_EXTS.some((ext) => base.endsWith(ext));
}

function cleanupUnnecessaryFiles(dir) {
  let removedCount = 0;
  function walk(currentDir) {
    let entries;
    try { entries = readdirSync(currentDir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (REMOVE_DIRS.has(entry.name)) {
          try { rmSync(fullPath, { recursive: true, force: true }); removedCount++; } catch { /* */ }
        } else {
          walk(fullPath);
        }
      } else if (entry.isFile()) {
        const name = entry.name;
        if (REMOVE_FILE_NAMES.has(name) || REMOVE_FILE_EXTS.some(e => name.endsWith(e))) {
          try { rmSync(fullPath, { force: true }); removedCount++; } catch { /* */ }
        }
      }
    }
  }
  walk(dir);
  return removedCount;
}
// ── Platform-specific: koffi ─────────────────────────────────────────────────
// koffi ships 18 platform pre-builds under koffi/build/koffi/{platform}_{arch}/.
// We only need the one matching the target.
function cleanupKoffi(nodeModulesDir, platform, arch) {
  const koffiDir = join(nodeModulesDir, 'koffi', 'build', 'koffi');
  if (!existsSync(koffiDir)) return 0;
  const keepTarget = `${platform}_${arch}`;
  let removed = 0;
  for (const entry of readdirSync(koffiDir)) {
    if (entry !== keepTarget) {
      try { rmSync(join(koffiDir, entry), { recursive: true, force: true }); removed++; } catch { /* */ }
    }
  }
  return removed;
}
// ── Platform-specific: scoped native packages ────────────────────────────────────────
// Packages like @napi-rs/canvas-darwin-arm64, @img/sharp-linux-x64, etc.
// Only the variant matching the target platform should survive.
//
// Some packages use non-standard platform names:
//   - @node-llama-cpp: "mac" instead of "darwin", "win" instead of "win32"
//   - sqlite-vec: "windows" instead of "win32" (unscoped, handled separately)
// We normalise them before comparison.
const PLATFORM_ALIASES = {
  darwin: 'darwin', mac: 'darwin',
  linux: 'linux', linuxmusl: 'linux',
  win32: 'win32', win: 'win32', windows: 'win32',
};
// Each regex MUST have capture group 1 = platform name and group 2 = arch name.
// Compound arch suffixes (e.g. "x64-msvc", "arm64-gnu", "arm64-metal") are OK —
//   strip the suffix after the first dash to get the base arch.
const PLATFORM_NATIVE_SCOPES = {
  '@napi-rs': /^(?:canvas|system-ocr)-(darwin|linux|win32)-(x64|arm64)/,
  '@img': /^sharp(?:-libvips)?-(darwin|linux(?:musl)?|win32)-(x64|arm64|arm|ppc64|riscv64|s390x)/,
  '@mariozechner': /^clipboard-(darwin|linux|win32)-(x64|arm64|universal)/,
  '@snazzah': /^davey-(darwin|linux|android|freebsd|win32|wasm32)-(x64|arm64|arm|ia32|arm64-gnu|arm64-musl|x64-gnu|x64-musl|x64-msvc|arm64-msvc|ia32-msvc|arm-eabi|arm-gnueabihf|wasi)/,
  '@lydell': /^node-pty-(darwin|linux|win32)-(x64|arm64)/,
  '@koromix': /^koffi-(darwin|linux|win32)-(x64|arm64)/,
  '@reflink': /^reflink-(darwin|linux|win32)-(x64|arm64|x64-gnu|x64-musl|arm64-gnu|arm64-musl|x64-msvc|arm64-msvc)/,
  '@node-llama-cpp': /^(mac|linux|win)-(arm64|x64|armv7l)(-metal|-cuda|-cuda-ext|-vulkan)?$/,
  '@esbuild': /^(darwin|linux|win32|android|freebsd|netbsd|openbsd|sunos|aix|openharmony)-(x64|arm64|arm|ia32|loong64|mips64el|ppc64|riscv64|s390x)/,
  '@openai': /^codex-(darwin|linux|win32)-(x64|arm64)$/,
  '@deepseek-ai': /^libreoffice-kit-(darwin|linux|win32)-(x64|arm64)(?:-glibc|-musl)?$/,
};
// Unscoped packages that follow a <name>-<platform>-<arch> convention.
// Each entry: { prefix, pattern } where pattern captures (platform, arch).
const UNSCOPED_NATIVE_PACKAGES = [
  // sqlite-vec uses "windows" instead of "win32"
  { prefix: 'sqlite-vec-', pattern: /^sqlite-vec-(darwin|linux|windows)-(x64|arm64)$/ },
];
function cleanupNativePlatformPackages(nodeModulesDir, platform, arch) {
  let removed = 0;
  // 1. Scoped packages (e.g. @snazzah/davey-darwin-arm64)
  for (const [scope, pattern] of Object.entries(PLATFORM_NATIVE_SCOPES)) {
    const scopeDir = join(nodeModulesDir, scope);
    if (!existsSync(scopeDir)) continue;
    for (const entry of readdirSync(scopeDir)) {
      const match = entry.match(pattern);
      if (!match) continue; // not a platform-specific package, leave it
      const pkgPlatform = PLATFORM_ALIASES[match[1]] || match[1];
      const pkgArch = baseArch(match[2]);
      const isMatch =
        pkgPlatform === platform &&
        (pkgArch === arch || pkgArch === 'universal');
      if (!isMatch) {
        try {
          rmSync(join(scopeDir, entry), { recursive: true, force: true });
          removed++;
        } catch { /* */ }
      }
    }
  }
  // 2. Unscoped packages (e.g. sqlite-vec-darwin-arm64)
  for (const { pattern } of UNSCOPED_NATIVE_PACKAGES) {
    let entries;
    try { entries = readdirSync(nodeModulesDir); } catch { continue; }
    for (const entry of entries) {
      const match = entry.match(pattern);
      if (!match) continue;
      const pkgPlatform = PLATFORM_ALIASES[match[1]] || match[1];
      const pkgArch = baseArch(match[2]);
      const isMatch =
        pkgPlatform === platform &&
        (pkgArch === arch || pkgArch === 'universal');
      if (!isMatch) {
        try {
          rmSync(join(nodeModulesDir, entry), { recursive: true, force: true });
          removed++;
        } catch { /* */ }
      }
    }
  }
  return removed;
}

// ── Bundled Codex runtime removal ─────────────────────────────────────────────
// Codex 二进制（@openai/codex 及其平台包，约 390MB）改为运行时按需安装：
// 用户经「编码 CLI 工具/下载中心」安装后，网关启动时以 OPENCLAW_CODEX_APP_SERVER_BIN
// 指向 mise 托管的 codex。此处从内置 OpenClaw 运行时移除该包，避免随安装包分发。
// 同时移除 @openclaw/codex 内指向 @openai/codex 的 .bin shim，避免残留无效转发。
function cleanupBundledCodexRuntime(nodeModulesDir) {
  let removed = 0;
  const openaiDir = join(nodeModulesDir, '@openai');
  if (existsSync(openaiDir)) {
    for (const entry of readdirSync(openaiDir)) {
      if (entry !== 'codex' && !entry.startsWith('codex-')) continue;
      try {
        rmSync(join(openaiDir, entry), { recursive: true, force: true });
        removed++;
      } catch { /* */ }
    }
  }
  const oclawCodexBin = join(nodeModulesDir, '@openclaw', 'codex', 'node_modules', '.bin');
  if (existsSync(oclawCodexBin)) {
    for (const entry of readdirSync(oclawCodexBin)) {
      if (entry !== 'codex' && !entry.startsWith('codex.')) continue;
      try {
        rmSync(join(oclawCodexBin, entry), { force: true });
        removed++;
      } catch { /* */ }
    }
  }
  return removed;
}
// ── Broken module patcher ─────────────────────────────────────────────────────
// Some bundled packages have transpiled CJS that sets `module.exports = exports.default`
// without ever assigning `exports.default`, leaving module.exports === undefined.
// This causes `TypeError: Cannot convert undefined or null to object` in Node.js 22+
// ESM interop (translators.js hasOwnProperty call).  We patch these after copying.
const MODULE_PATCHES = {
  // node-domexception@1.0.0: index.js sets module.exports = undefined.
  // Node.js 18+ has DOMException as a built-in global; this shim re-exports it.
  'node-domexception/index.js': [
    "'use strict';",
    '// Shim: original transpiled file sets module.exports = exports.default (undefined).',
    '// Node.js 18+ has DOMException as a built-in global.',
    'const dom = globalThis.DOMException ||',
    '  class DOMException extends Error {',
    "    constructor(msg, name) { super(msg); this.name = name || 'Error'; }",
    '  };',
    'module.exports = dom;',
    'module.exports.DOMException = dom;',
    'module.exports.default = dom;',
  ].join('\n') + '\n',
};
function patchBrokenModules(nodeModulesDir) {
  let count = 0;
  for (const [rel, content] of Object.entries(MODULE_PATCHES)) {
    const target = join(nodeModulesDir, rel);
    if (existsSync(target)) {
      writeFileSync(target, content, 'utf8');
      count++;
    }
  }
  // https-proxy-agent: add a CJS `require` condition only when we can point to
  // a real CommonJS entry. Mapping `require` to an ESM file can cause
  // ERR_REQUIRE_CYCLE_MODULE in Node.js CLI/TUI flows.
  const hpaPkgPath = join(nodeModulesDir, 'https-proxy-agent', 'package.json');
  if (existsSync(hpaPkgPath)) {
    try {
      const { existsSync: fsExistsSync } = require('fs');
      const raw = readFileSync(hpaPkgPath, 'utf8');
      const pkg = JSON.parse(raw);
      const exp = pkg.exports;
      const hasRequireCondition = Boolean(
        (exp && typeof exp === 'object' && exp.require) ||
        (exp && typeof exp === 'object' && exp['.'] && exp['.'].require)
      );
      const pkgDir = dirname(hpaPkgPath);
      const mainEntry = typeof pkg.main === 'string' ? pkg.main : null;
      const dotImport = exp && typeof exp === 'object' && exp['.'] && typeof exp['.'].import === 'string'
        ? exp['.'].import
        : null;
      const rootImport = exp && typeof exp === 'object' && typeof exp.import === 'string'
        ? exp.import
        : null;
      const importEntry = dotImport || rootImport;
      const cjsCandidates = [
        mainEntry,
        importEntry && importEntry.endsWith('.js') ? importEntry.replace(/\.js$/, '.cjs') : null,
        './dist/index.cjs',
      ].filter(Boolean);
      const requireTarget = cjsCandidates.find((candidate) =>
        fsExistsSync(join(pkgDir, candidate)),
      );
      // Only patch if exports exists, lacks a CJS `require` condition, and we
      // have a verified CJS target file.
      if (exp && !hasRequireCondition && requireTarget) {
        pkg.exports = {
          '.': {
            import: importEntry || requireTarget,
            require: requireTarget,
            default: importEntry || requireTarget,
          },
        };
        writeFileSync(hpaPkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
        count++;
        console.log(`[after-pack] 🩹 Patched https-proxy-agent exports for CJS compatibility (require=${requireTarget})`);
      }
    } catch (err) {
      console.warn('[after-pack] ⚠️  Failed to patch https-proxy-agent:', err.message);
    }
  }

  // lru-cache CJS/ESM interop fix 已在 bundle-openclaw.mjs 的 patchBrokenModules 中完成，
  // afterPack 的 cpSync 会将已补丁的文件原样复制到 dest 目录，无需重复递归扫描。

  if (count > 0) {
    console.log(`[after-pack] 🩹 Patched ${count} broken module(s) in ${nodeModulesDir}`);
  }
}
// ── Plugin ID mismatch patcher ───────────────────────────────────────────────
// Some plugins (e.g. wecom) have a compiled JS entry that hardcodes a different
// ID than what openclaw.plugin.json declares.  The Gateway rejects mismatches,
// so we fix them after copying.
const PLUGIN_ID_FIXES = {
  'wecom-openclaw-plugin': 'wecom',
  'openclaw-qqbot': 'qqbot',
  'openclaw-lark': 'feishu-openclaw-plugin',
};
function patchPluginIds(pluginDir, expectedId) {
  const manifestPath = join(pluginDir, 'openclaw.plugin.json');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const manifestId = manifest.id;
    if (manifestId !== expectedId) {
      manifest.id = expectedId;
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      console.log(`[after-pack] 🩹 Patching manifest ID: "${manifestId}" → "${expectedId}"`);
    }
  }

  const pkgJsonPath = join(pluginDir, 'package.json');
  if (!existsSync(pkgJsonPath)) return;
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  const extensionEntries = pkg.openclaw?.extensions?.filter((e) => typeof e === 'string') ?? [];
  const entryFiles = [pkg.main, pkg.module, ...extensionEntries].filter(Boolean);
  for (const entry of entryFiles) {
    const entryPath = join(pluginDir, entry);
    if (!existsSync(entryPath)) continue;
    let content = readFileSync(entryPath, 'utf8');
    let patched = false;
    for (const [wrongId, correctId] of Object.entries(PLUGIN_ID_FIXES)) {
      if (correctId !== expectedId) continue;
      const pattern = new RegExp(`(\\bid\\s*:\\s*)(["'])${wrongId.replace(/-/g, '\\-')}\\2`, 'g');
      const replaced = content.replace(pattern, `$1$2${correctId}$2`);
      if (replaced !== content) {
        content = replaced;
        patched = true;
        console.log(`[after-pack] 🩹 Patching plugin ID in ${entry}: "${wrongId}" → "${correctId}"`);
      }
    }
    if (patched) {
      writeFileSync(entryPath, content, 'utf8');
    }
  }

  // Patch package.json openclaw.channel.id so the npm package's channel metadata
  // matches the canonical plugin id. The Gateway reads this when validating /
  // repairing configured channel plugins, so a leftover upstream id (e.g.
  // "openclaw-lark") vs the effective id ("feishu-openclaw-plugin") breaks startup.
  const channel = pkg.openclaw?.channel;
  if (channel && typeof channel.id === 'string') {
    for (const [wrongId, correctId] of Object.entries(PLUGIN_ID_FIXES)) {
      if (correctId !== expectedId) continue;
      if (channel.id === wrongId) {
        channel.id = correctId;
        writeFileSync(pkgJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
        console.log(`[after-pack] 🩹 Patching package.json channel id: "${wrongId}" → "${correctId}"`);
      }
    }
  }
}
// ── Plugin bundler ───────────────────────────────────────────────────────────
// Bundles a single OpenClaw plugin (and its transitive deps) from node_modules
// directly into the packaged resources directory.
//
// IMPORTANT: This project uses pnpm. pnpm uses a virtual store (.pnpm/) structure
// where packages are isolated. We use BFS to traverse the virtual store and
// collect only the packages that are actual dependencies of the plugin.
/**
 * 查找包所在 virtual store 的 node_modules 目录
 * pnpm 结构: node_modules/.pnpm/<pkg>/node_modules/<pkg>
 * 通过向上遍历找到最近的 node_modules 目录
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
 * 列出 node_modules 目录下的所有包
 */
function listPkgs(nodeModulesDir) {
  const result = [];
  const nDir = normWin(nodeModulesDir);
  if (!existsSync(nDir)) return result;
  for (const entry of readdirSync(nDir)) {
    if (entry === '.bin') continue;
    const fullPath = join(nodeModulesDir, entry);
    if (entry.startsWith('@')) {
      let subs;
      try { subs = readdirSync(normWin(fullPath)); } catch { continue; }
      for (const sub of subs) {
        result.push({ name: `${entry}/${sub}`, fullPath: join(fullPath, sub) });
      }
    } else {
      result.push({ name: entry, fullPath });
    }
  }
  return result;
}
/**
 * 打包插件到目标目录
 * 使用 pnpm virtual store BFS 遍历收集传递依赖
 */
function bundlePlugin(nodeModulesRoot, npmName, destDir) {
  const pkgPath = join(nodeModulesRoot, ...npmName.split('/'));
  if (!existsSync(pkgPath)) {
    console.warn(`[after-pack] ⚠️  Plugin package not found: ${pkgPath}. Run pnpm install.`);
    return false;
  }
  let realPluginPath;
  try { realPluginPath = realpathSync(pkgPath); } catch { realPluginPath = pkgPath; }
  // 复制插件包本身
  if (existsSync(normWin(destDir))) rmSync(normWin(destDir), { recursive: true, force: true });
  mkdirSync(normWin(destDir), { recursive: true });
  cpSync(normWin(realPluginPath), normWin(destDir), { recursive: true, dereference: true, filter: runtimeCopyFilter });
  // 通过 pnpm virtual store BFS 收集传递依赖
  const collected = new Map();
  const queue = [];
  const rootVirtualNM = getVirtualStoreNodeModules(realPluginPath);
  if (!rootVirtualNM) {
    console.warn(`[after-pack] ⚠️  Could not find virtual store for ${npmName}, skipping deps.`);
    return true;
  }
  queue.push({ nodeModulesDir: rootVirtualNM, skipPkg: npmName });
  // 读取插件的 peerDependencies 用于跳过
  const SKIP_PACKAGES = new Set(['typescript', '@playwright/test']);
  const SKIP_SCOPES = ['@types/'];
  try {
    const pluginPkg = JSON.parse(readFileSync(join(destDir, 'package.json'), 'utf8'));
    for (const peer of Object.keys(pluginPkg.peerDependencies || {})) {
      SKIP_PACKAGES.add(peer);
    }
  } catch { /* ignore */ }
  while (queue.length > 0) {
    const { nodeModulesDir, skipPkg } = queue.shift();
    for (const { name, fullPath } of listPkgs(nodeModulesDir)) {
      if (name === skipPkg) continue;
      if (SKIP_PACKAGES.has(name) || SKIP_SCOPES.some(s => name.startsWith(s))) continue;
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
  // 复制收集到的依赖到 destDir/node_modules
  const destNM = join(destDir, 'node_modules');
  mkdirSync(destNM, { recursive: true });
  const copiedNames = new Set();
  let count = 0;
  for (const [rp, pkgName] of collected) {
    if (copiedNames.has(pkgName)) continue;
    copiedNames.add(pkgName);
    const d = join(destNM, pkgName);
    try {
      mkdirSync(normWin(dirname(d)), { recursive: true });
      cpSync(normWin(rp), normWin(d), { recursive: true, dereference: true, filter: runtimeCopyFilter });
      count++;
    } catch (e) {
      console.warn(`[after-pack]   Skipped dep ${pkgName}: ${e.message}`);
    }
  }
  console.log(`[after-pack] ✅ Plugin ${npmName}: copied ${count} deps to ${destDir}`);
  return true;
}
// ── Main hook ────────────────────────────────────────────────────────────────
/**
 * @param {import('electron-builder').AfterPackContext} context
 */
module.exports = async function afterPack(context) {
  const appOutDir = context.appOutDir;
  const platform = context.electronPlatformName; // 'win32' | 'darwin' | 'linux'
  const arch = resolveArch(context.arch);
  console.log(`[after-pack] Target: ${platform}/${arch}`);
  // 使用 __dirname 而不是 process.cwd() 确保路径正确
  const projectRoot = join(__dirname, '..');
  const src = join(projectRoot, 'build', 'openclaw', 'node_modules');
  let resourcesDir;
  if (platform === 'darwin') {
    const appName = context.packager.appInfo.productFilename;
    resourcesDir = join(appOutDir, `${appName}.app`, 'Contents', 'Resources');
  } else {
    resourcesDir = join(appOutDir, 'resources');
  }
  // 复制国产 tokenizer 词表（若已构建）；缺失不阻塞打包，运行期缺表会显式报错并给出安装指引
  const tokenizerTablesSrc = join(projectRoot, 'node_modules', '.cache', 'yuna', 'tokenizer-tables');
  const tokenizerTablesDest = join(resourcesDir, 'tokenizer-tables');
  if (existsSync(tokenizerTablesSrc)) {
    mkdirSync(tokenizerTablesDest, { recursive: true });
    cpSync(tokenizerTablesSrc, tokenizerTablesDest, { recursive: true });
    console.log('[after-pack] ✅ tokenizer tables copied.');
  } else {
    console.warn('[after-pack] ⚠️  tokenizer tables not found; run scripts/build-tokenizer-tables.mjs before packaging.');
  }

  const openclawRoot = join(resourcesDir, 'openclaw');
  const dest = join(openclawRoot, 'node_modules');
  const nodeModulesRoot = join(projectRoot, 'node_modules');
  const pluginsDestRoot = join(resourcesDir, 'openclaw-plugins');
  if (!existsSync(src)) {
    console.warn('[after-pack] ⚠️  build/openclaw/node_modules not found. Run bundle-openclaw first.');
    return;
  }
  // 1. Copy node_modules (electron-builder skips it due to .gitignore)
  const depCount = readdirSync(src, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== '.bin')
    .length;

  // 复制到 resources/openclaw/node_modules
  // 注意：openclaw 通过 extraResources 复制，不在 asar 中，所以不需要复制到 app.asar.unpacked
  console.log(`[after-pack] Copying ${depCount} openclaw dependencies to ${dest} ...`);
  cpSync(src, dest, { recursive: true, filter: runtimeCopyFilter });
  console.log('[after-pack] ✅ openclaw node_modules copied.');

  // 2. 复制 bundled npm 生态（node_modules/npm、node_modules/corepack）
  //    electron-builder 遵守 .gitignore 中的 "node_modules/" 规则，extraResources
  //    复制时会静默跳过 node_modules 目录，因此必须在 afterPack 阶段手动复制。
  //    内置 node 已迁移到 mise，打包机从当前 Node 安装复制 npm 生态（保留旧残留目录兼容）。
  const npmSourceCandidates = [
    join(projectRoot, 'resources', 'bin', `${platform}-${arch}`, 'node_modules'),
    join(dirname(process.execPath), 'node_modules'),
  ];
  const binSrcNM = npmSourceCandidates.find((c) => existsSync(join(c, 'npm')));
  const binDestNM = join(resourcesDir, 'bin', 'node_modules');
  if (binSrcNM) {
    for (const pkg of ['npm', 'corepack']) {
      const srcPkg = join(binSrcNM, pkg);
      if (!existsSync(srcPkg)) {
        if (pkg === 'npm') {
          console.warn(`[after-pack] ⚠️  npm not found in ${binSrcNM} → bundled npm skipped.`);
          break;
        }
        continue;
      }
      cpSync(srcPkg, join(binDestNM, pkg), { recursive: true });
    }
    console.log('[after-pack] ✅ bundled npm ecosystem copied.');
  } else {
    console.warn('[after-pack] ⚠️  npm not found in current Node installation or resources/bin → bundled npm skipped.');
  }

  const missingRuntimePackages = ELECTRON_MAIN_RUNTIME_PACKAGES.filter((pkgName) => {
    const pkgJson = join(dest, ...pkgName.split('/'), 'package.json');
    return !existsSync(pkgJson);
  });
  if (missingRuntimePackages.length > 0) {
    throw new Error(
      `[after-pack] Missing required Electron main runtime packages after copy: ${missingRuntimePackages.join(', ')}`,
    );
  }

  // Patch broken modules whose CJS transpiled output sets module.exports = undefined,
  // causing TypeError in Node.js 22+ ESM interop.
  patchBrokenModules(dest);
  cleanupKnownRuntimeJunk(openclawRoot, platform, arch);
  // 1.1 Bundle OpenClaw plugins directly from node_modules into packaged resources.
  //     This is intentionally done in afterPack (not extraResources) because:
  //     - electron-builder silently skips extraResources entries whose source
  //       directory doesn't exist (build/openclaw-plugins/ may not be pre-generated)
  //     - node_modules/ is excluded by .gitignore so the deps copy must be manual
  // info 外部插件列表（openclaw 未内聚的插件）
  // 注意：qqbot 已在 openclaw@2026.3.31 中内聚，无需外部打包
  // feishu 需要外部打包，因为 openclaw 内置版本可能不是最新的
  const BUNDLED_PLUGINS = [
    { npmName: '@soimy/dingtalk', pluginId: 'dingtalk' },
    { npmName: '@wecom/wecom-openclaw-plugin', pluginId: 'wecom' },
    { npmName: '@larksuite/openclaw-lark', pluginId: 'feishu-openclaw-plugin' },
    { npmName: '@openclaw/discord', pluginId: 'discord' },
    { npmName: '@openclaw/qqbot', pluginId: 'qqbot' },
    { npmName: '@openclaw/whatsapp', pluginId: 'whatsapp' },
    { npmName: '@tencent-weixin/openclaw-weixin', pluginId: 'openclaw-weixin' },
  ];
  mkdirSync(pluginsDestRoot, { recursive: true });
  const LOCAL_RESOURCE_PLUGINS = [
    { pluginId: 'clawx-openai-image', sourceDir: join(projectRoot, 'resources', 'openclaw-plugins', 'clawx-openai-image') },
  ];
  for (const { pluginId, sourceDir } of LOCAL_RESOURCE_PLUGINS) {
    const pluginDestDir = join(pluginsDestRoot, pluginId);
    if (!existsSync(sourceDir)) continue;
    console.log(`[after-pack] Copying local plugin ${sourceDir} -> ${pluginDestDir}`);
    rmSync(pluginDestDir, { recursive: true, force: true });
    cpSync(sourceDir, pluginDestDir, { recursive: true });
    cleanupUnnecessaryFiles(pluginDestDir);
  }
  for (const { npmName, pluginId } of BUNDLED_PLUGINS) {
    const pluginDestDir = join(pluginsDestRoot, pluginId);
    console.log(`[after-pack] Bundling plugin ${npmName} -> ${pluginDestDir}`);
    const ok = bundlePlugin(nodeModulesRoot, npmName, pluginDestDir);
    if (ok) {
      const pluginNM = join(pluginDestDir, 'node_modules');
      cleanupUnnecessaryFiles(pluginDestDir);
      cleanupKnownRuntimeJunk(pluginDestDir, platform, arch);
      if (existsSync(pluginNM)) {
        cleanupKoffi(pluginNM, platform, arch);
        cleanupNativePlatformPackages(pluginNM, platform, arch);
      }
      // Fix hardcoded plugin ID mismatches in compiled JS
      patchPluginIds(pluginDestDir, pluginId);
    }
  }

  // 1.2 Copy built-in extension node_modules that electron-builder skipped.
  //     OpenClaw 3.31+ ships built-in extensions (discord, qqbot, etc.) under
  //     dist/extensions/<ext>/node_modules/. These are skipped by extraResources
  //     because .gitignore contains "node_modules/".
  //
  //     Extension code is loaded via shared chunks in dist/ (e.g. outbound-*.js)
  //     which resolve modules from the top-level openclaw/node_modules/, NOT from
  //     the extension's own node_modules/. So we must merge extension deps into
  //     the top-level node_modules/ as well.
  const buildExtDir = join(projectRoot, 'build', 'openclaw', 'dist', 'extensions');
  const packExtDir = join(openclawRoot, 'dist', 'extensions');
  if (existsSync(buildExtDir)) {
    let extNMCount = 0;
    let mergedPkgCount = 0;
    for (const extEntry of readdirSync(buildExtDir, { withFileTypes: true })) {
      if (!extEntry.isDirectory()) continue;
      const srcNM = join(buildExtDir, extEntry.name, 'node_modules');
      if (!existsSync(srcNM)) continue;

      // Copy to extension's own node_modules (for direct requires from extension code)
      const destExtNM = join(packExtDir, extEntry.name, 'node_modules');
      if (!existsSync(destExtNM)) {
        cpSync(srcNM, destExtNM, { recursive: true, filter: runtimeCopyFilter });
      }
      extNMCount++;

      // Merge into top-level openclaw/node_modules/ (for shared chunks in dist/)
      for (const pkgEntry of readdirSync(srcNM, { withFileTypes: true })) {
        if (!pkgEntry.isDirectory() || pkgEntry.name === '.bin') continue;
        const srcPkg = join(srcNM, pkgEntry.name);
        const destPkg = join(dest, pkgEntry.name);

        if (pkgEntry.name.startsWith('@')) {
          // Scoped package — iterate sub-entries
          for (const scopeEntry of readdirSync(srcPkg, { withFileTypes: true })) {
            if (!scopeEntry.isDirectory()) continue;
            const srcScoped = join(srcPkg, scopeEntry.name);
            const destScoped = join(destPkg, scopeEntry.name);
            if (!existsSync(destScoped)) {
              mkdirSync(dirname(destScoped), { recursive: true });
              cpSync(srcScoped, destScoped, { recursive: true, filter: runtimeCopyFilter });
              mergedPkgCount++;
            }
          }
        } else {
          if (!existsSync(destPkg)) {
            cpSync(srcPkg, destPkg, { recursive: true, filter: runtimeCopyFilter });
            mergedPkgCount++;
          }
        }
      }
    }
    if (extNMCount > 0) {
      console.log(`[after-pack] ✅ Copied node_modules for ${extNMCount} built-in extension(s), merged ${mergedPkgCount} packages into top-level.`);
    }
  }
  // 2. General cleanup on the full openclaw directory (not just node_modules)
  console.log('[after-pack] 🧹 Cleaning up unnecessary files ...');
  const removedRoot = cleanupUnnecessaryFiles(openclawRoot);
  console.log(`[after-pack] ✅ Removed ${removedRoot} unnecessary files/directories.`);
  // 3. Platform-specific: strip koffi non-target platform binaries
  const koffiRemoved = cleanupKoffi(dest, platform, arch);
  if (koffiRemoved > 0) {
    console.log(`[after-pack] ✅ koffi: removed ${koffiRemoved} non-target platform binaries (kept ${platform}_${arch}).`);
  }
  // 4. Platform-specific: strip wrong-platform native packages
  const nativeRemoved = cleanupNativePlatformPackages(dest, platform, arch);
  if (nativeRemoved > 0) {
    console.log(`[after-pack] ✅ Removed ${nativeRemoved} non-target native platform packages.`);
  }
  // 4.1 移除内置 Codex 二进制（改运行时按需安装），约省 390MB
  const codexRemoved = cleanupBundledCodexRuntime(dest);
  if (codexRemoved > 0) {
    console.log(`[after-pack] ✅ Removed bundled Codex runtime (${codexRemoved} packages); installed on demand at runtime.`);
  }

  // 5. Patch lru-cache in app.asar.unpacked
  // Production dependencies (electron-updater → semver → lru-cache@6,
  // posthog-node → proxy agents → lru-cache@7, etc.) end up inside app.asar.
  // Older CJS versions lack the `LRUCache` named export, breaking
  // `import { LRUCache }` in Electron 40+ (Node.js 22+ ESM interop).
  const asarUnpackedDir = join(resourcesDir, 'app.asar.unpacked');
  if (existsSync(asarUnpackedDir)) {
    // 5.1 Platform-specific cleanup on app.asar.unpacked（安全网：防止 before-pack 未完全过滤的非目标平台原生包）
    // 递归遍历所有嵌套 node_modules（如 claude-agent-sdk 内部嵌套的平台变体包）
    const asarUnpackedNM = join(asarUnpackedDir, 'node_modules');
    if (existsSync(asarUnpackedNM)) {
      const allNMdirs = [asarUnpackedNM];
      const collectNestedNM = (currentDir) => {
        let entries;
        try { entries = readdirSync(normWin(currentDir), { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const fullPath = join(currentDir, entry.name);
          if (entry.name === 'node_modules') {
            allNMdirs.push(fullPath);
          }
          collectNestedNM(fullPath);
        }
      };
      collectNestedNM(asarUnpackedNM);
      console.log(`[after-pack] Found ${allNMdirs.length} node_modules directories in app.asar.unpacked`);

      let totalKoffiRemoved = 0;
      let totalNativeRemoved = 0;
      let totalJunkRemoved = 0;
      for (const nmDir of allNMdirs) {
        totalKoffiRemoved += cleanupKoffi(nmDir, platform, arch);
        totalNativeRemoved += cleanupNativePlatformPackages(nmDir, platform, arch);
        totalJunkRemoved += cleanupUnnecessaryFiles(nmDir);
      }
      if (totalKoffiRemoved > 0) {
        console.log(`[after-pack] ✅ app.asar.unpacked koffi: removed ${totalKoffiRemoved} non-target platform binaries.`);
      }
      if (totalNativeRemoved > 0) {
        console.log(`[after-pack] ✅ app.asar.unpacked: removed ${totalNativeRemoved} non-target native platform packages.`);
      }
      if (totalJunkRemoved > 0) {
        console.log(`[after-pack] ✅ app.asar.unpacked: removed ${totalJunkRemoved} unnecessary files.`);
      }
      // 清理 known runtime junk（如 tree-sitter 非目标平台 prebuilds）
      const asarRuntimeJunkRemoved = cleanupKnownRuntimeJunk(asarUnpackedDir, platform, arch);
      if (asarRuntimeJunkRemoved > 0) {
        console.log(`[after-pack] ✅ app.asar.unpacked: removed ${asarRuntimeJunkRemoved} runtime junk entries.`);
      }
    }

    let asarLruCount = 0;
    const lruStack = [asarUnpackedDir];
    while (lruStack.length > 0) {
      const dir = lruStack.pop();
      let entries;
      try { entries = readdirSync(normWin(dir), { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const fullPath = join(dir, entry.name);
        let isDirectory = entry.isDirectory();
        if (!isDirectory) {
          try { isDirectory = statSync(normWin(fullPath)).isDirectory(); } catch { isDirectory = false; }
        }
        if (!isDirectory) continue;
        if (entry.name === 'lru-cache') {
          const pkgPath = join(fullPath, 'package.json');
          if (!existsSync(normWin(pkgPath))) { lruStack.push(fullPath); continue; }
          let pkg = null;
          try {
            pkg = JSON.parse(readFileSync(normWin(pkgPath), 'utf8'));
            if (pkg.type === 'module') continue; // ESM — already exports LRUCache
            const mainFile = pkg.main || 'index.js';
            const entryFile = join(fullPath, mainFile);
            if (!existsSync(normWin(entryFile))) continue;
            const original = readFileSync(normWin(entryFile), 'utf8');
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
              writeFileSync(normWin(entryFile), patched, 'utf8');
              asarLruCount++;
              console.log(`[after-pack] 🩹 Patched lru-cache CJS (v${pkg.version}) in app.asar.unpacked`);
            }
          } catch (err) {
            console.warn(`[after-pack] ⚠️  Failed to patch lru-cache CJS at ${fullPath}:`, err.message);
          }

          // lru-cache v7 ESM entry exports default only; add named export.
          if (pkg) {
            const moduleFile = typeof pkg.module === 'string' ? pkg.module : null;
            if (moduleFile) {
              const esmEntry = join(fullPath, moduleFile);
              if (existsSync(normWin(esmEntry))) {
                try {
                  const esmOriginal = readFileSync(normWin(esmEntry), 'utf8');
                  if (
                    esmOriginal.includes('export default LRUCache') &&
                    !esmOriginal.includes('export { LRUCache')
                  ) {
                    const esmPatched = [esmOriginal, '', 'export { LRUCache }', ''].join('\n');
                    writeFileSync(normWin(esmEntry), esmPatched, 'utf8');
                    asarLruCount++;
                    console.log(`[after-pack] 🩹 Patched lru-cache ESM (v${pkg.version}) in app.asar.unpacked`);
                  }
                } catch (err) {
                  console.warn(`[after-pack] ⚠️  Failed to patch lru-cache ESM at ${fullPath}:`, err.message);
                }
              }
            }
          }
        } else {
          lruStack.push(fullPath);
        }
      }
    }
    if (asarLruCount > 0) {
      console.log(`[after-pack] 🩹 Patched ${asarLruCount} lru-cache instance(s) in app.asar.unpacked`);
    }
  }
};

// 测试用内部导出：供单元测试直接校验裁剪逻辑，不影响打包主流程
module.exports.__test__ = {
  cleanupNodeModulesRuntimeJunk,
  cleanupNativePlatformPackages,
  cleanupBundledCodexRuntime,
};
