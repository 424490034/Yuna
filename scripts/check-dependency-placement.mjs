/**
 * 检查 dependency 包放置位置是否正确
 *
 * 检查项：
 *   1. @types/* 包不应在 dependencies 中（应放 devDependencies）
 *   2. 在 src/main/ 中找不到引用的包可能应放 devDependencies
 *
 * 用法: node scripts/check-dependency-placement.mjs
 * 退出码: 0=通过, 1=有错误
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const rootDir = process.cwd();
const mainDir = join(rootDir, 'src', 'main');

// ── 读取 package.json ──────────────────────────────────────────────
const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf-8'));
const dependencies = Object.keys(pkg.dependencies || {});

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
  // 插件体系运行时依赖：官方插件包与共享底包由插件加载器按包名解析，
  // src/main 只以非字面量说明符（requiredImport/optionalImport）加载宿主服务，
  // 静态扫描看不到具体包名；这些包必须在 dependencies 中才会被 electron-builder 打入 asar。
  // 其一：官方能力插件（tool 家族 + connector 家族），由用户在插件面板启用后由 Loader 加载
  '@deepseek-ai/dsh-tool-todo',
  '@deepseek-ai/dsh-tool-fs',
  '@deepseek-ai/dsh-tool-bash',
  '@deepseek-ai/dsh-tool-pwsh',
  '@deepseek-ai/dsh-tool-jobs',
  '@deepseek-ai/dsh-tool-skill',
  '@deepseek-ai/dsh-tool-goal',
  '@deepseek-ai/dsh-tool-subagent',
  '@deepseek-ai/dsh-tool-subagent-control',
  '@deepseek-ai/dsh-feishu',
  '@deepseek-ai/dsh-notion',
  '@deepseek-ai/dsh-dingtalk',
  '@deepseek-ai/dsh-wecom',
  '@deepseek-ai/dsh-tencent-meeting',
  '@deepseek-ai/dsh-tencent-docs',
  '@deepseek-ai/dsh-linear',
  // 官方模型路由插件：由 dsh composition 按包名字符串加载，src/main 无静态 import
  '@deepseek-ai/dsh-llm-pi-ai',
  // 其二：官方共享底包，显式钉 alpha 线版本以覆盖 bridge 子进程 rc.1 的 hoist（否则 ESM 具名导出缺失）
  '@deepseek-ai/dsh-subprocess',
  '@deepseek-ai/dsh-fs',
  '@deepseek-ai/dsh-shell',
  '@deepseek-ai/dsh-skill',
  '@deepseek-ai/dsh-tools',
  '@deepseek-ai/dsh-scope',
  '@deepseek-ai/dsh-timeout',
  '@deepseek-ai/dsh-attachment',
  '@deepseek-ai/dsh-brand',
  '@deepseek-ai/dsh-util-values',
  '@deepseek-ai/dsh-typert-protocol',
  '@deepseek-ai/dsh-home-paths',
  '@deepseek-ai/dsh-launch-environment',
  '@deepseek-ai/dsh-output-retention',
  '@deepseek-ai/dsh-user-questions',
  '@deepseek-ai/dsh-jobs',
  '@deepseek-ai/dsh-commands',
  '@deepseek-ai/dsh-error',
  '@deepseek-ai/dsh-lazy-require',
  '@deepseek-ai/dsh-win32-process',
  '@deepseek-ai/dsh-util-crypto',
  '@deepseek-ai/dsh-util-time',
  '@deepseek-ai/dsh-atomic-write',
  '@deepseek-ai/dsh-mcp-client',
  '@deepseek-ai/dsh-mcp-resources',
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
  if (!mainImports.has(dep) && !RUNTIME_REQUIRED.has(dep)) {
    console.error(`[错误] "${dep}" 在 src/main/ 中未找到引用，可能应放在 devDependencies 中`);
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
