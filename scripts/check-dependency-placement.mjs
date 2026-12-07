/**
 * 检查 dependency 包放置位置是否正确
 *
 * 检查项：
 *   1. @types/* 包不应在 dependencies 中（应放 devDependencies）
 *   2. 在 src/main/ 中找不到引用的包可能应放 devDependencies
 *   3. 宿主供包清单（scripts/dsh-host-runtime-packages.json）与 root
 *      dependencies 双向一致：清单包必须已声明且版本一致
 *
 * 用法: node scripts/check-dependency-placement.mjs
 * 退出码: 0=通过, 1=有错误
 */
import { readdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';

const rootDir = process.cwd();
const mainDir = join(rootDir, 'src', 'main');

// ── 读取 package.json ──────────────────────────────────────────────
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf-8'));
const dependencies = Object.keys(pkg.dependencies || {});
const dependencyVersions = pkg.dependencies || {};

// ── 宿主供包清单（由 scripts/sync-dsh-host-packages.mjs 生成） ─────
// 语义：这些包不被 src/main 直接引用，而是 Yuna 作为 dsh 插件宿主向
// 插件生态提供的运行时 peer 面；必须在 dependencies 中才会被
// electron-builder 打入 asar，供插件安装闸门解析。
const hostManifestPath = join(rootDir, 'scripts', 'dsh-host-runtime-packages.json');
const hostPackages = existsSync(hostManifestPath)
  ? (JSON.parse(readFileSync(hostManifestPath, 'utf-8')).packages ?? {})
  : {};

// ── 扫描 src/main/ 中的 import ─────────────────────────────────────
function* walkFiles(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(fullPath);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      yield fullPath;
    }
  }
}

/**
 * 判断一个 specifier 是否是合法的 npm 包名
 */
function isValidNpmPackage(specifier) {
  if (specifier.includes('${')) return false;
  if (/\s/.test(specifier)) return false;
  if (specifier === 'src') return false;
  if (/^(@[a-z0-9][a-z0-9\-_\.]*\/)?[a-z0-9][a-z0-9\-_\.]*$/.test(specifier)) return true;
  if (/^node:[a-z_]+$/.test(specifier)) return true;
  return false;
}

const mainImports = new Set();

for (const filePath of walkFiles(mainDir)) {
  let content = readFileSync(filePath, 'utf-8');
  // 去除不包含 projectRequire 的模板字面量，避免误匹配
  // 保留含 projectRequire 的模板字面量（如 inferenceWorkerSource.ts、TesseractService.ts 中的 Worker 源码）
  content = content.replace(/`[\s\S]*?`/g, (match) => {
    if (/\bprojectRequire\b/.test(match)) return match;
    return '';
  });

  const importRegex =
    /(?:from|require|projectRequire(?:\.resolve)?|import|requiredImport|optionalImport)\s*\(?\s*['"]([^'"]+)['"]/g;
  // createRequire(...).resolve('x') 形式（如 LspService 预解析 typescript 入口）
  const resolveRegex = /\.resolve\(\s*['"]([^'"]+)['"]\s*\)/g;
  // 从 specifier 提取包名（深路径如 ssh2/lib/protocol/constants → ssh2；scope 包取两段）
  const extractPkgName = (specifier) => {
    const parts = specifier.split('/');
    return specifier.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
  };
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    const specifier = match[1];
    if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
    const pkgName = extractPkgName(specifier);
    if (!pkgName || !isValidNpmPackage(pkgName)) continue;
    mainImports.add(pkgName);
  }
  // resolve 形式仅当包名在 dependencies 中才计入：
  // 目标是给 dependencies 里被 .resolve() 引用的包认定"已引用"，
  // 同时避免 path.resolve('assets/config.json') 之类的文件路径误匹配
  while ((match = resolveRegex.exec(content)) !== null) {
    const specifier = match[1];
    if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
    const pkgName = extractPkgName(specifier);
    if (!pkgName || !isValidNpmPackage(pkgName)) continue;
    if (!dependencies.includes(pkgName)) continue;
    mainImports.add(pkgName);
  }
}

/**
 * 已知运行时必需包（跳过规则 2 检查）
 *
 * 这些包在 src/main/ 中没有直接的 import/require 语句，
 * 但实际运行时被主进程通过 require() 加载：
 *   - Vite 构建主进程时将 npm 包全部外部化（保留 require()）
 *   - electron-builder 只将 dependencies 打入 asar
 *   - renderer 的组件（如 features/videoDesktop）通过 src/main/ 的
 *     跨目录引用导入了 @icon-park/react → react → react-dom
 *   - @ai-sdk/*、@modelcontextprotocol/sdk 等在 renderer 侧通过
 *     Electron IPC 间接引入，主进程 chunk 加载时需要
 *   - default-gateway、music-metadata、node-fetch 等通过动态
 *     import() 被 node_modules 链式依赖使用
 */
const RUNTIME_REQUIRED = new Set([
  '@icon-park/react',
  '@ai-sdk/devtools',
  '@ai-sdk/google-vertex',
  '@modelcontextprotocol/sdk',
  'default-gateway',
  'gpt-tokenizer',
  'music-metadata',
  'node-fetch',
  'querystring',
  'source-map-support',
  'react',
  'react-dom',
  '@tiptap/suggestion',
  '@tiptap/extension-history',
  '@tiptap/extension-placeholder',
  // 本地语音 TTS 引擎：由渲染层本地语音链路动态加载（Vite 打包），src/main 无静态引用
  'kokoro-js',
  // elysia 的 peerDependency，运行时被 elysia dist 顶层 require()，
  // src/main/ 无直接引用，但 electron-builder 需将其打包进 asar
  '@sinclair/typebox',
  // 远程扩展安全桥由渲染层与 Headless Server 共用，src/main/ 无直接引用
  '@noble/curves',
  '@noble/hashes',
  // @deepseek-ai 宿主供包（官方插件包与共享底包）已外置到
  // scripts/dsh-host-runtime-packages.json 统一管理（规则 3 校验一致性）
  // pi-ai：dsh-connect-* 插件直接 peer 的三方模型运行时（非 @deepseek-ai 前缀，
  // 不在官方闭包口径内），由插件加载器按包名解析宿主副本
  '@earendil-works/pi-ai',
]);

// ── 执行检查 ────────────────────────────────────────────────────────
let hasErrors = false;

for (const dep of dependencies) {
  // 规则 1: @types/* 不应在 dependencies 中
  if (dep.startsWith('@types/')) {
    console.error(`[错误] "${dep}" 是类型定义包，应放在 devDependencies 中`);
    hasErrors = true;
    continue;
  }

  // 规则 2: 如果在 src/main/ 中找不到引用，可能应放 devDependencies
  //        （宿主供包清单中的包豁免——它们供 dsh 插件生态解析，见规则 3）
  if (!mainImports.has(dep) && !RUNTIME_REQUIRED.has(dep) && !(dep in hostPackages)) {
    console.error(`[错误] "${dep}" 在 src/main/ 中未找到引用，可能应放在 devDependencies 中`);
    hasErrors = true;
  }
}

// 规则 3: 宿主供包清单与 root dependencies 双向一致
//   3a. 清单中的包必须在 dependencies 中声明（否则打包后插件 peer 不可解析）
//   3b. 清单版本必须与 dependencies 钉值一致（防止单边漂移）
for (const [name, manifestVersion] of Object.entries(hostPackages)) {
  if (!(name in dependencyVersions)) {
    console.error(`[错误] 宿主供包 "${name}" 在清单中但未在 dependencies 声明，运行 scripts/sync-dsh-host-packages.mjs 同步`);
    hasErrors = true;
  } else if (dependencyVersions[name] !== manifestVersion) {
    console.error(
      `[错误] 宿主供包 "${name}" 版本不一致：dependencies=${dependencyVersions[name]} 清单=${manifestVersion}，运行 scripts/sync-dsh-host-packages.mjs 同步`,
    );
    hasErrors = true;
  }
}

if (hasErrors) {
  console.error('\n存在依赖放置错误，请将有问题的包移入 devDependencies。');
  process.exit(1);
} else {
  console.log('✓ 所有依赖放置位置正确');
  process.exit(0);
}
