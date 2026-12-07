/**
 * sync-dsh-host-packages — 宿主供包清单同步（对齐官方 dsh 发行闭包）
 *
 * 背景：Yuna 作为 dsh 插件宿主，安装闸门要求插件 peerDependencies 的
 * `@deepseek-ai/*` 在宿主 node_modules 根部可解析（打包后 = app 根）。
 * 开发环境靠 shamefully-hoist 掩盖了声明缺失，生产打包只带生产依赖闭包，
 * 未显式声明的宿主供包在打包后不可解析 → 插件安装报错。
 *
 * 本脚本以官方 dsh 发行包（@deepseek-ai/dsh@<dshLine>）的生产依赖闭包为
 * 唯一口径，重新生成 scripts/dsh-host-runtime-packages.json（宿主供包清单）
 * 并把缺失包补进 root package.json dependencies。升级 dsh 版本线后必须重跑。
 *
 * 用法: node scripts/sync-dsh-host-packages.mjs [--dsh-line 0.2.3-alpha.3]
 * 退出码: 0=已同步（可能有改动），1=失败
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const REG = 'https://registry.npmmirror.com';
const CACHE = join(rootDir, 'node_modules', '.cache', 'dsh-host-sync');
const DEFAULT_DSH_LINE = '0.2.3-alpha.3';

// ── 参数 ──────────────────────────────────────────────────────────
let dshLine = DEFAULT_DSH_LINE;
const lineArg = process.argv.indexOf('--dsh-line');
if (lineArg > 0 && process.argv[lineArg + 1]) dshLine = process.argv[lineArg + 1];

// ── npm 元数据抓取（npmmirror，带本地缓存） ────────────────────────
mkdirSync(CACHE, { recursive: true });

function fetchManifest(name, version) {
  const fp = join(CACHE, `${name.replace('/', '_')}@${version}.json`);
  if (existsSync(fp)) return JSON.parse(readFileSync(fp, 'utf-8'));
  const url =
    version === 'latest'
      ? `${REG}/${encodeURIComponent(name)}/latest`
      : `${REG}/${encodeURIComponent(name)}/${version}`;
  const data = JSON.parse(execFileSync('curl.exe', ['-s', '--max-time', '30', url], { encoding: 'utf-8' }));
  if (!data || data.error) throw new Error(`registry error ${name}@${version}`);
  writeFileSync(fp, JSON.stringify(data));
  return data;
}

/** 按区间解析具体版本：prerelease 区间取基线（~4.2.0-alpha.2 → 4.2.0-alpha.2），其余近似取值 */
function resolveVersion(range, dshLineLocal) {
  const m = /^\^?~?(\d+\.\d+\.\d+-(?:alpha|rc|beta)\.\d+)/.exec(range);
  if (m) return m[1];
  if (/^[\^~]?0\.2\.3-alpha/.test(range) || range.includes('workspace:')) return dshLineLocal;
  if (/^\d/.test(range)) return range;
  if (/^\^?\d+\.\d+\.\d+/.test(range)) return range.replace(/^[\^~]/, '');
  return 'latest';
}

// ── BFS 官方发行生产依赖闭包（dependencies + optionalDependencies） ─
const visited = new Map();
const queue = [['@deepseek-ai/dsh', dshLine]];
while (queue.length > 0) {
  const batch = queue.splice(0, 12);
  const manifests = [];
  for (const [name, version] of batch) {
    try {
      manifests.push({ name, manifest: fetchManifest(name, version) });
    } catch {
      // 个别三方包版本解析失败（如镜像缺版本）：跳过该子树，不影响 @deepseek-ai 集
    }
  }
  for (const { name, manifest } of manifests) {
    if (visited.has(name)) continue;
    visited.set(name, manifest.version);
    // 生产闭包含 dependencies + optionalDependencies + peerDependencies
    // （pnpm auto-install-peers 默认开启，官方发行环境实际可解析面包含 peer）
    const deps = {
      ...(manifest.dependencies || {}),
      ...(manifest.optionalDependencies || {}),
      ...(manifest.peerDependencies || {}),
    };
    for (const [dep, range] of Object.entries(deps)) {
      if (visited.has(dep)) continue;
      queue.push([dep, resolveVersion(range, dshLine)]);
    }
  }
}

// ── 组装清单（口径过滤） ──────────────────────────────────────────
const pkgPath = join(rootDir, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
const rootDeps = pkg.dependencies ?? {};

// 平台原生包不在清单：包装器（node-addon-system / libreoffice-kit）的
// optionalDependencies 已按 os/cpu 自动装对应平台
const NATIVE_SUFFIX = /-(darwin|linux|win32)-(x64|arm64|arm|ia32)(-glibc|-musl)?$/;

const packages = {};
for (const name of [...visited.keys()].sort()) {
  if (!name.startsWith('@deepseek-ai/') || name === '@deepseek-ai/dsh') continue;
  if (NATIVE_SUFFIX.test(name)) continue;
  // 版本钉值以 root 现值为准（保持版本线一致，避免闭包重算把已钉版本拉走）
  packages[name] = rootDeps[name] ?? visited.get(name);
}

const manifestPath = join(rootDir, 'scripts', 'dsh-host-runtime-packages.json');
const existing = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf-8')) : null;

// 清单累积性：既有清单条目并入（curated 包如 connector 家族可能不在闭包内，
// 或三方口径包手动登记过），避免重算时丢失
if (existing?.packages) {
  for (const [name, version] of Object.entries(existing.packages)) {
    if (!(name in packages)) packages[name] = rootDeps[name] ?? version;
  }
}

// ── 补进 root dependencies ────────────────────────────────────────
let added = 0;
for (const [name, version] of Object.entries(packages)) {
  if (!(name in rootDeps)) {
    rootDeps[name] = version;
    added += 1;
  }
}
if (added > 0) {
  pkg.dependencies = Object.fromEntries(Object.entries(rootDeps).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
}

const sortedPackages = Object.fromEntries(Object.entries(packages).sort(([a], [b]) => a.localeCompare(b)));
const out = {
  $schema: '生成器：scripts/sync-dsh-host-packages.mjs（勿手工编辑）',
  口径: `官方 dsh 发行（@deepseek-ai/dsh@${dshLine}）生产闭包（含 peer）∪ 既有清单；CLI 本体与平台原生包除外`,
  packages: sortedPackages,
};
writeFileSync(manifestPath, JSON.stringify(out, null, 2) + '\n', 'utf-8');

console.log(`✓ 宿主供包清单已同步（${Object.keys(sortedPackages).length} 包）`);
console.log(`  口径: @deepseek-ai/dsh@${dshLine} 生产闭包（含 peer）∪ 既有清单`);
console.log(`  root dependencies 新增: ${added}`);
