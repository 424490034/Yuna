// sync-builtin-team-repo — 内置团队专家目录同步（来源 agency-agents，MIT）
// 用法：
//   1. 已有本地副本：YUNA_BUILTIN_TEAM_SOURCE=<path> node scripts/sync-builtin-team-repo.mjs
//   2. 无本地副本：   node scripts/sync-builtin-team-repo.mjs --clone
//      （从 https://github.com/msitarzewski/agency-agents 浅克隆到 node_modules/.cache 后同步）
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

function ensureUpstreamClone() {
  if (fs.existsSync(cloneCacheDir) && fs.existsSync(path.join(cloneCacheDir, '.git'))) {
    return cloneCacheDir;
  }
  console.log(`[builtin-team] cloning ${upstreamRepoUrl} -> ${cloneCacheDir}`);
  execSync(`git clone --depth 1 ${upstreamRepoUrl} "${cloneCacheDir}"`, { stdio: 'inherit' });
  return cloneCacheDir;
}

const wantClone = process.argv.includes('--clone');
if (wantClone && !configuredSource) {
  ensureUpstreamClone();
}

const sourceRoot = sourceCandidates.find((candidate) => {
  if (!fs.existsSync(candidate)) {
    return false;
  }
  return fs.statSync(candidate).isDirectory();
});

if (!sourceRoot) {
  const tried = sourceCandidates.join(', ');
  console.error(`[builtin-team] source repo not found. tried: ${tried}; 或使用 --clone 从上游拉取`);
  process.exit(1);
}

fs.rmSync(targetRoot, { recursive: true, force: true });
copyDocs(sourceRoot, targetRoot);
const copied = (function countMd(dir) {
  let n = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      n += countMd(path.join(dir, entry.name));
    } else if (entry.name.toLowerCase().endsWith('.md')) {
      n += 1;
    }
  }
  return n;
})(targetRoot);
console.log(`[builtin-team] synced ${sourceRoot} -> ${targetRoot} (${copied} md files)`);
