// sync-builtin-team-repo — 内置团队专家目录同步（来源 agency-agents，MIT）
// 用法：
//   1. 已有本地副本：YUNA_BUILTIN_TEAM_SOURCE=<path> pnpm sync:builtin-team
//   2. 无本地副本：   自动从 https://github.com/msitarzewski/agency-agents 浅克隆到 node_modules/.cache 后同步（无需参数）
//      （克隆前参考 install-all 逻辑探测本地代理 127.0.0.1:10808，可用则走代理，--port 可自定义端口）
//   3. 打包校验：     node scripts/sync-builtin-team-repo.mjs --ensure
//      （目录完整则直接通过；缺失/不足阈值时自动拉取并同步，仍不达标退出码 1 中断调用方）
// 目标：resources/builtin-team/agency-agents（仅复制 .md 与 LICENSE，跳过噪音目录）
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const upstreamRepoUrl = 'https://github.com/msitarzewski/agency-agents.git';
const cloneCacheDir = path.join(projectRoot, 'node_modules', '.cache', 'agency-agents-upstream');

const configuredSource = process.env.YUNA_BUILTIN_TEAM_SOURCE;
const fallbackSourceRoots = [
  path.resolve(projectRoot, '..', 'agency-agents'),
  cloneCacheDir,
];

// 本地代理默认值（与 install-all 保持一致）
const PROXY_HOST = '127.0.0.1';
const DEFAULT_PROXY_PORT = 10808;

// 解析命令行代理端口参数
function parsePort() {
  const idx = process.argv.indexOf('--port');
  if (idx !== -1 && process.argv[idx + 1]) {
    const p = parseInt(process.argv[idx + 1], 10);
    if (!Number.isNaN(p) && p > 0 && p < 65536) return p;
  }
  return DEFAULT_PROXY_PORT;
}

// 检测本地代理端口是否可用
function checkProxyAvailable(port) {
  return new Promise((resolve) => {
    // 注意：createConnection 的 timeout 是空闲超时，不能用它做连接超时判断
    const socket = createConnection({ host: PROXY_HOST, port });
    let done = false;

    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(false);
      }
    }, 2000);

    socket.on('connect', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      }
    });
    socket.on('error', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

const targetRoot = path.join(projectRoot, 'resources', 'builtin-team', 'agency-agents');

// info 完整性阈值：上游全量约 300 个专家 md，低于该值视为目录不完整（防半途同步/误删）
const MIN_EXPECTED_MD = 100;

const SKIP_DIRS = new Set(['.git', '.github', 'examples', 'integrations', 'node_modules', 'scripts']);

// info 仅同步 .md 与 LICENSE（与 Async 打包语义一致，避免无关文件入库）
const EXTRA_COPY_FILES = new Set(['LICENSE', 'LICENSE.md', 'LICENSE.txt']);

function shouldCopyFile(fullPath) {
  const name = path.basename(fullPath);
  if (EXTRA_COPY_FILES.has(name)) {
    return true;
  }
  return path.extname(fullPath).toLowerCase() === '.md';
}

function copyDocs(sourceDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        continue;
      }
      copyDocs(path.join(sourceDir, entry.name), path.join(destDir, entry.name));
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    const sourceFile = path.join(sourceDir, entry.name);
    if (!shouldCopyFile(sourceFile)) {
      continue;
    }
    fs.copyFileSync(sourceFile, path.join(destDir, entry.name));
  }
}

function countMd(dir) {
  let n = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      n += countMd(path.join(dir, entry.name));
    } else if (entry.name.toLowerCase().endsWith('.md')) {
      n += 1;
    }
  }
  return n;
}

async function ensureUpstreamClone() {
  if (fs.existsSync(cloneCacheDir) && fs.existsSync(path.join(cloneCacheDir, '.git'))) {
    console.log('[builtin-team] using cached upstream clone:', cloneCacheDir);
    return cloneCacheDir;
  }
  // 参考 install-all：克隆前探测本地代理，可用则注入进程级代理环境变量（不改全局 git 配置）
  const port = parsePort();
  const proxyUrl = `http://${PROXY_HOST}:${port}`;
  if (await checkProxyAvailable(port)) {
    console.log(`[builtin-team] 检测到本地代理 ${proxyUrl}，克隆走代理`);
    process.env.HTTP_PROXY = proxyUrl;
    process.env.HTTPS_PROXY = proxyUrl;
    process.env.http_proxy = proxyUrl;
    process.env.https_proxy = proxyUrl;
  } else {
    console.log('[builtin-team] 未检测到本地代理，克隆走直连');
  }
  console.log(`[builtin-team] cloning ${upstreamRepoUrl} -> ${cloneCacheDir}`);
  execSync(`git clone --depth 1 ${upstreamRepoUrl} "${cloneCacheDir}"`, { stdio: 'inherit' });
  return cloneCacheDir;
}

async function findSourceRoot() {
  const candidates = configuredSource ? [path.resolve(configuredSource)] : fallbackSourceRoots;
  let sourceRoot = candidates.find(
    (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory(),
  );
  // 源仓库未安装时自动从上游拉取（显式指定 YUNA_BUILTIN_TEAM_SOURCE 时不自动拉取）
  if (!sourceRoot && !configuredSource) {
    console.warn('[builtin-team] 本地源仓库未安装，自动从上游拉取 …');
    await ensureUpstreamClone();
    sourceRoot = fallbackSourceRoots.find(
      (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory(),
    );
  }
  if (!sourceRoot) {
    const tried = candidates.join(', ');
    console.error(`[builtin-team] source repo not found. tried: ${tried}`);
    process.exit(1);
  }
  return sourceRoot;
}

async function runSync() {
  const sourceRoot = await findSourceRoot();
  fs.rmSync(targetRoot, { recursive: true, force: true });
  copyDocs(sourceRoot, targetRoot);
  const copied = countMd(targetRoot);
  console.log(`[builtin-team] synced ${sourceRoot} -> ${targetRoot} (${copied} md files)`);
}

// info --ensure：打包前置校验（完整即通过；不完整自动拉取补齐，仍不达标退出码 1）
if (process.argv.includes('--ensure')) {
  const complete = fs.existsSync(targetRoot) && countMd(targetRoot) >= MIN_EXPECTED_MD;
  if (complete) {
    console.log(`[builtin-team] ✅ catalog complete at ${targetRoot} (${countMd(targetRoot)} md files)`);
    process.exit(0);
  }
  console.warn('[builtin-team] ⚠️  catalog 缺失或不完整，开始自动拉取补齐 …');
  await ensureUpstreamClone();
  await runSync();
  const after = fs.existsSync(targetRoot) ? countMd(targetRoot) : 0;
  if (after < MIN_EXPECTED_MD) {
    console.error(`[builtin-team] ❌ 自动补齐后仍不完整 (${after}/${MIN_EXPECTED_MD} md)`);
    process.exit(1);
  }
  console.log(`[builtin-team] ✅ catalog 已自动补齐并通过校验 (${after} md files)`);
  process.exit(0);
}

await runSync();
