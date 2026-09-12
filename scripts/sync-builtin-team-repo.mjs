// sync-builtin-team-repo — 内置团队专家目录同步（来源 agency-agents，MIT）
// 用法：
//   1. 已有本地副本：YUNA_BUILTIN_TEAM_SOURCE=<path> pnpm sync:builtin-team
//   2. 无本地副本：   pnpm sync:builtin-team --clone（或 node scripts/sync-builtin-team-repo.mjs --clone）
//      （从 https://github.com/msitarzewski/agency-agents 浅克隆到 node_modules/.cache 后同步）
//   3. 打包校验：     node scripts/sync-builtin-team-repo.mjs --ensure
//      （目录完整则直接通过；缺失/不足阈值时自动拉取并同步，仍不达标退出码 1 中断调用方）
// 目标：resources/builtin-team/agency-agents（仅复制 .md 与 LICENSE，跳过噪音目录）
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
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
const sourceCandidates = configuredSource ? [path.resolve(configuredSource)] : fallbackSourceRoots;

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

function ensureUpstreamClone() {
  if (fs.existsSync(cloneCacheDir) && fs.existsSync(path.join(cloneCacheDir, '.git'))) {
    console.log('[builtin-team] using cached upstream clone:', cloneCacheDir);
    return cloneCacheDir;
  }
  console.log(`[builtin-team] cloning ${upstreamRepoUrl} -> ${cloneCacheDir}`);
  execSync(`git clone --depth 1 ${upstreamRepoUrl} "${cloneCacheDir}"`, { stdio: 'inherit' });
  return cloneCacheDir;
}

function findSourceRoot() {
  const candidates = configuredSource ? [path.resolve(configuredSource)] : fallbackSourceRoots;
  const sourceRoot = candidates.find(
    (candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory(),
  );
  if (!sourceRoot) {
    const tried = candidates.join(', ');
    console.error(`[builtin-team] source repo not found. tried: ${tried}; 或使用 --clone 从上游拉取`);
    process.exit(1);
  }
  return sourceRoot;
}

function runSync() {
  const sourceRoot = findSourceRoot();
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
  ensureUpstreamClone();
  runSync();
  const after = fs.existsSync(targetRoot) ? countMd(targetRoot) : 0;
  if (after < MIN_EXPECTED_MD) {
    console.error(`[builtin-team] ❌ 自动补齐后仍不完整 (${after}/${MIN_EXPECTED_MD} md)`);
    process.exit(1);
  }
  console.log(`[builtin-team] ✅ catalog 已自动补齐并通过校验 (${after} md files)`);
  process.exit(0);
}

// info --clone：无本地副本时先从上游拉取再同步
if (process.argv.includes('--clone') && !configuredSource) {
  ensureUpstreamClone();
}

runSync();
