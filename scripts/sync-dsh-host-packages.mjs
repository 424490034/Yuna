/**
 * sync-dsh-host-packages — 宿主供包清单同步。
 *
 * 以 dsh 发行包的生产依赖闭包为口径，重建宿主供包清单，并把缺少的
 * @deepseek-ai 包补齐到根 dependencies。升级 dsh 版本线后必须重跑。
 *
 * 用法: node scripts/sync-dsh-host-packages.mjs [--dsh-line 0.4.0-alpha.1]
 * 退出码: 0=已更新，1=失败
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// 仓库根目录
const rootDir = process.cwd();
// 允许通过环境变量切换镜像源，默认走 npm 官方源
const REG = (process.env.DSH_NPM_REGISTRY ?? 'https://registry.npmjs.org').replace(/\/$/, '');
// 元数据缓存目录
const CACHE = join(rootDir, 'node_modules', '.cache', 'dsh-host-sync');
// 默认 dsh 发行版本
const DEFAULT_DSH_LINE = '0.4.0-alpha.1';
// 不跟随 dsh 版本线的独立包
const INDEPENDENT_PACKAGES = new Set(['@deepseek-ai/node-addon-system']);

// ── 参数 ──────────────────────────────────────────────────────────
let dshLine = DEFAULT_DSH_LINE;
const lineArg = process.argv.indexOf('--dsh-line');
if (lineArg > 0 && process.argv[lineArg + 1]) dshLine = process.argv[lineArg + 1];

// ── npm 元数据抓取（带本地缓存） ──────────────────────────────────
mkdirSync(CACHE, { recursive: true });

/** 获取单个包版本的完整 manifest。 */
function fetchManifest(name, version) {
  const fp = join(CACHE, `${name.replace('/', '_')}@${version}.json`);
  if (existsSync(fp)) return JSON.parse(readFileSync(fp, 'utf-8'));
  const url =
    version === 'latest'
      ? `${REG}/${encodeURIComponent(name)}/latest`
      : `${REG}/${encodeURIComponent(name)}/${version}`;
  let data;
  try {
    data = JSON.parse(execFileSync('curl.exe', ['-sS', '-L', '--max-time', '45', url], { encoding: 'utf-8' }));
  } catch (error) {
    throw new Error(`registry request failed ${name}@${version}: ${error.message}`);
  }
  if (!data || data.error) throw new Error(`registry error ${name}@${version}: ${data?.error ?? 'invalid response'}`);
  writeFileSync(fp, JSON.stringify(data));
  return data;
}

/** 将 dsh 依赖声明的精确或近似版本转成可抓取的版本号。 */
function resolveVersion(range, dshLineLocal) {
  const text = String(range).trim();
  if (text.startsWith('workspace:')) return dshLineLocal;
  const exact = /^[\^~]?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(text);
  if (exact) return exact[1];
  return 'latest';
}

// ── BFS 发行生产依赖闭包（dependencies + optional + peer） ────────
const visited = new Map();
const queue = [['@deepseek-ai/dsh', dshLine]];
while (queue.length > 0) {
  const batch = queue.splice(0, 12);
  const manifests = [];
  for (const [name, version] of batch) {
    try {
      manifests.push({ name, manifest: fetchManifest(name, version) });
    } catch (error) {
      // dsh 命名空间的包缺失会改变宿主供包面，必须显式失败
      if (name.startsWith('@deepseek-ai/')) throw error;
    }
  }
  for (const { manifest } of manifests) {
    if (visited.has(manifest.name)) continue;
    visited.set(manifest.name, manifest.version);
    const deps = {
      ...(manifest.dependencies || {}),
      ...(manifest.optionalDependencies || {}),
      ...(manifest.peerDependencies || {}),
    };
    for (const [dep, range] of Object.entries(deps)) {
      // 仅遍历 dsh 命名空间，第三方包的依赖不会进入宿主供包清单
      if (!dep.startsWith('@deepseek-ai/') || visited.has(dep)) continue;
      queue.push([dep, resolveVersion(range, dshLine)]);
    }
  }
}

// ── 组装清单（口径过滤） ──────────────────────────────────────────
const pkgPath = join(rootDir, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
const rootDeps = pkg.dependencies ?? {};

// 平台原生包不在清单：包装器的 optionalDependencies 会按 os/cpu 自动选择
const NATIVE_SUFFIX = /-(darwin|linux|win32)-(x64|arm64|arm|ia32)(-glibc|-musl)?$/;

// 仅排除与桌面 IDE 无关且会引入大体积原生资产的应用特性包
const EXCLUDE = [
  /^@deepseek-ai\/dsh-(web|web-app|web-frontend|headless|hmr)$/,
  /^@deepseek-ai\/dsh-(terminal|tmux-context)/,
  /^@deepseek-ai\/dsh-experimental-/,
  /^@deepseek-ai\/dsh-(speech-to-text|text-to-speech|read-aloud)/,
  /^@deepseek-ai\/dsh-office-kit$/,
  /^@deepseek-ai\/libreoffice-kit/,
  /^@deepseek-ai\/dsh-forge/,
];
const isExcluded = (name) => EXCLUDE.some((re) => re.test(name));

const packages = {};
for (const name of [...visited.keys()].sort()) {
  if (!name.startsWith('@deepseek-ai/') || name === '@deepseek-ai/dsh') continue;
  if (NATIVE_SUFFIX.test(name) || isExcluded(name)) continue;
  packages[name] = visited.get(name);
}

// 根直接依赖但不在 dsh 闭包内的 @deepseek-ai 包（独立版本线或连接器）
// 仍发布当前版本线时保留；已下线的历史包从供包清单中移除。
for (const [name, currentVersion] of Object.entries(rootDeps)) {
  if (!name.startsWith('@deepseek-ai/') || name in packages || name === '@deepseek-ai/dsh') continue;
  if (NATIVE_SUFFIX.test(name) || isExcluded(name)) continue;
  if (INDEPENDENT_PACKAGES.has(name)) {
    packages[name] = currentVersion;
    continue;
  }
  try {
    const manifest = fetchManifest(name, dshLine);
    if (manifest.version === dshLine) packages[name] = manifest.version;
  } catch {
    // 该包已不在当前发行线，交由下方根依赖清理流程移除
  }
}

// ── 同步 root dependencies 版本、补充与移除 ───────────────────────
let added = 0;
let updated = 0;
let removed = 0;
for (const [name, version] of Object.entries(packages)) {
  if (!(name in rootDeps)) {
    rootDeps[name] = version;
    added += 1;
  } else if (rootDeps[name] !== version) {
    rootDeps[name] = version;
    updated += 1;
  }
}
for (const name of Object.keys(rootDeps)) {
  if (!name.startsWith('@deepseek-ai/') || name in packages) continue;
  if (name === '@deepseek-ai/node-addon-system') continue;
  delete rootDeps[name];
  removed += 1;
}
if (added > 0 || updated > 0 || removed > 0) {
  pkg.dependencies = Object.fromEntries(Object.entries(rootDeps).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
}

const sortedPackages = Object.fromEntries(Object.entries(packages).sort(([a], [b]) => a.localeCompare(b)));
const out = {
  $schema: '生成器：scripts/sync-dsh-host-packages.mjs（勿手工编辑）',
  口径: `@deepseek-ai/dsh@${dshLine} 生产闭包（含 peer）∪ 仍在当前线发布的直接依赖；应用特性与平台原生包除外`,
  packages: sortedPackages,
};
const manifestPath = join(rootDir, 'scripts', 'dsh-host-runtime-packages.json');
writeFileSync(manifestPath, JSON.stringify(out, null, 2) + '\n', 'utf-8');

console.log(`✓ 宿主供包清单已更新（${Object.keys(sortedPackages).length} 包）`);
console.log(`  口径: @deepseek-ai/dsh@${dshLine} 生产闭包（含 peer）∪ 当前线直接依赖`);
console.log(`  root dependencies 新增 ${added}、更新 ${updated}、移除 ${removed}`);
