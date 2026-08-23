#!/usr/bin/env node

/**
 * bundle-preinstalled-skills.mjs
 *
 * 默认从本地缓存打包预安装技能到 build/preinstalled-skills/ 目录。
 * 仅在传入 --update 或 UPDATE_PREINSTALLED_SKILLS=1 时从远程仓库刷新缓存。
 * 同时扫描 src/skills/ 下的本地技能并一并打包。
 * 这些技能会在应用首次启动时自动加载。
 */

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const MANIFEST_PATH = join(ROOT, 'resources', 'skills', 'preinstalled-manifest.json');
const OUTPUT_ROOT = join(ROOT, 'build', 'preinstalled-skills');
const CACHE_ROOT = join(ROOT, 'build', '.preinstalled-skills-cache');
const TMP_ROOT = join(ROOT, 'build', '.tmp-preinstalled-skills');
const CACHE_TMP_ROOT = join(ROOT, 'build', '.tmp-preinstalled-skills-cache');
// info 本地技能源目录
const LOCAL_SKILLS_ROOT = join(ROOT, 'src', 'skills');
const SHOULD_UPDATE_CACHE = process.argv.includes('--update') || process.env.UPDATE_PREINSTALLED_SKILLS === '1';
const CACHE_LOCK_PATH = join(CACHE_ROOT, '.preinstalled-lock.json');

/**
 * 加载预安装技能清单
 */
function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    throw new Error(`Missing manifest: ${MANIFEST_PATH}`);
  }
  const raw = readFileSync(MANIFEST_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || !Array.isArray(parsed.skills)) {
    throw new Error('Invalid preinstalled-skills manifest format');
  }
  for (const item of parsed.skills) {
    // info 本地技能仅需slug标记
    if (item.local) {
      if (!item.slug) {
        throw new Error(`Invalid local manifest entry: ${JSON.stringify(item)}`);
      }
      continue;
    }
    if (!item.slug || !item.repo || !item.repoPath) {
      throw new Error(`Invalid manifest entry: ${JSON.stringify(item)}`);
    }
  }
  return parsed.skills;
}

/**
 * 加载预安装技能缓存锁定文件
 */
function loadCacheLock() {
  if (!existsSync(CACHE_LOCK_PATH)) {
    throw new Error(`Missing cached preinstalled skills. Run "pnpm run skills:update" first.`);
  }
  const raw = readFileSync(CACHE_LOCK_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || !Array.isArray(parsed.skills)) {
    throw new Error('Invalid cached preinstalled-skills lock format');
  }
  return parsed;
}

/**
 * 按仓库和引用分组（跳过本地技能）
 */
function groupByRepoRef(entries) {
  const grouped = new Map();
  for (const entry of entries) {
    // info 本地技能不需要从远程仓库拉取
    if (entry.local) continue;
    const ref = entry.ref || 'main';
    const key = `${entry.repo}#${ref}`;
    if (!grouped.has(key)) grouped.set(key, { repo: entry.repo, ref, entries: [] });
    grouped.get(key).entries.push(entry);
  }
  return [...grouped.values()];
}

/**
 * 创建仓库目录名
 */
function createRepoDirName(repo, ref) {
  return `${repo.replace(/[\\/]/g, '__')}__${ref.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
}

/**
 * 规范化仓库路径
 */
function normalizeRepoPath(repoPath) {
  return repoPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * 判断是否应该复制技能文件
 */
function shouldCopySkillFile(srcPath) {
  const base = basename(srcPath);
  if (base === '.git') return false;
  if (base === '.subset.tar') return false;
  return true;
}

/**
 * 计算技能目录内容哈希（sha256），用于运行时检测技能内容变更
 * 递归收集所有文件的相对路径与内容，按路径排序后统一哈希
 * 文件的新增、删除、修改均可被感知
 */
function computeSkillContentHash(dir) {
  const hash = createHash('sha256');
  const files = [];

  // info 递归收集文件列表，跳过无关目录
  const walk = (current, relative) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === '.subset.tar') continue;
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      const abs = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile()) {
        files.push({ rel, abs });
      }
    }
  };

  walk(dir, '');
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  // info 路径与内容一起参与哈希，确保结构性变更也能感知
  for (const file of files) {
    hash.update(file.rel);
    hash.update('\0');
    hash.update(readFileSync(file.abs));
    hash.update('\0');
  }
  return hash.digest('hex');
}

/**
 * 扫描本地技能目录（src/skills/），返回每个技能的slug和路径
 */
function scanLocalSkills() {
  if (!existsSync(LOCAL_SKILLS_ROOT)) {
    return [];
  }
  const skills = [];
  const entries = readdirSync(LOCAL_SKILLS_ROOT, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.')) continue;
    const skillDir = join(LOCAL_SKILLS_ROOT, entry.name);
    const skillManifest = join(skillDir, 'SKILL.md');
    if (!existsSync(skillManifest)) continue;
    skills.push({ slug: entry.name, sourceDir: skillDir });
  }
  return skills;
}

/**
 * 解压归档文件
 */
function extractArchive(archiveFileName, cwd) {
  // Windows 上使用内置的 tar 命令（Windows 10 1803+ 自带）
  execSync(`tar -xf "${archiveFileName}"`, { cwd, stdio: 'inherit' });
}

/**
 * 从 GitHub 稀疏检出仓库
 */
function fetchSparseRepo(repo, ref, paths, checkoutDir) {
  const remote = `https://github.com/${repo}.git`;
  mkdirSync(checkoutDir, { recursive: true });
  const archiveFileName = '.subset.tar';
  const archivePath = join(checkoutDir, archiveFileName);
  const archivePaths = [...new Set(paths.map(normalizeRepoPath))];

  // 使用原生 execSync 执行 git 命令
  execSync(`git init "${checkoutDir}"`, { stdio: 'inherit' });
  execSync(`git -C "${checkoutDir}" remote add origin ${remote}`, { stdio: 'inherit' });
  execSync(`git -C "${checkoutDir}" fetch --depth 1 origin ${ref}`, { stdio: 'inherit' });
  // 使用 git archive 导出指定目录
  execSync(`git -C "${checkoutDir}" archive --format=tar --output="${archiveFileName}" FETCH_HEAD ${archivePaths.join(' ')}`, { stdio: 'inherit' });
  extractArchive(archiveFileName, checkoutDir);
  rmSync(archivePath, { force: true });

  const commit = execSync(`git -C "${checkoutDir}" rev-parse FETCH_HEAD`, { encoding: 'utf8' }).trim();
  return commit;
}

/**
 * 校验技能目录是否包含 SKILL.md
 */
function assertSkillManifest(slug, targetDir) {
  const skillManifest = join(targetDir, 'SKILL.md');
  if (!existsSync(skillManifest)) {
    throw new Error(`Skill ${slug} is missing SKILL.md after copy`);
  }
}

/**
 * 准备输出目录
 */
function prepareOutputRoot() {
  rmSync(OUTPUT_ROOT, { recursive: true, force: true });
  mkdirSync(OUTPUT_ROOT, { recursive: true });
}

/**
 * 刷新远程技能缓存
 */
async function updateRemoteSkillsCache(manifestSkills) {
  const groups = groupByRepoRef(manifestSkills);

  rmSync(TMP_ROOT, { recursive: true, force: true });
  mkdirSync(TMP_ROOT, { recursive: true });
  rmSync(CACHE_TMP_ROOT, { recursive: true, force: true });
  mkdirSync(CACHE_TMP_ROOT, { recursive: true });

  const cacheLock = {
    generatedAt: new Date().toISOString(),
    skills: [],
  };

  // 并行获取所有仓库
  console.log(`开始并行获取 ${groups.length} 个仓库...`);
  const startTime = Date.now();

  const fetchResults = await Promise.all(
    groups.map(async (group) => {
      const repoDir = join(TMP_ROOT, createRepoDirName(group.repo, group.ref));
      const sparsePaths = [...new Set(group.entries.map((entry) => entry.repoPath))];

      console.log(`Fetching ${group.repo} @ ${group.ref}`);

      try {
        const commit = await new Promise((resolve, reject) => {
          try {
            const result = fetchSparseRepo(group.repo, group.ref, sparsePaths, repoDir);
            resolve(result);
          } catch (err) {
            reject(err);
          }
        });

        console.log(`   commit ${commit}`);

        return { group, repoDir, commit, success: true };
      } catch (err) {
        console.error(`   ❌ 获取失败: ${err.message}`);
        return { group, repoDir, commit: null, success: false, error: err.message };
      }
    })
  );

  const fetchTime = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`✅ 仓库获取完成，耗时 ${fetchTime}s`);

  for (const { group, repoDir, commit, success, error } of fetchResults) {
    if (!success) {
      throw new Error(`获取仓库失败: ${group.repo} - ${error}`);
    }

    for (const entry of group.entries) {
      const sourceDir = join(repoDir, entry.repoPath);
      const targetDir = join(CACHE_TMP_ROOT, entry.slug);

      if (!existsSync(sourceDir)) {
        throw new Error(`Missing source path in repo checkout: ${entry.repoPath}`);
      }

      rmSync(targetDir, { recursive: true, force: true });
      cpSync(sourceDir, targetDir, { recursive: true, dereference: true, filter: shouldCopySkillFile });
      assertSkillManifest(entry.slug, targetDir);

      const requestedVersion = (entry.version || '').trim();
      const resolvedVersion = !requestedVersion || requestedVersion === 'main'
        ? commit
        : requestedVersion;
      cacheLock.skills.push({
        slug: entry.slug,
        version: resolvedVersion,
        repo: entry.repo,
        repoPath: entry.repoPath,
        ref: group.ref,
        commit,
      });

      console.log(`   OK ${entry.slug}`);
    }
  }

  writeFileSync(join(CACHE_TMP_ROOT, '.preinstalled-lock.json'), `${JSON.stringify(cacheLock, null, 2)}\n`, 'utf8');
  rmSync(CACHE_ROOT, { recursive: true, force: true });
  cpSync(CACHE_TMP_ROOT, CACHE_ROOT, { recursive: true, dereference: true, filter: shouldCopySkillFile });
  rmSync(TMP_ROOT, { recursive: true, force: true });
  rmSync(CACHE_TMP_ROOT, { recursive: true, force: true });
  console.log(`Preinstalled skills cache ready: ${CACHE_ROOT}`);
}

/**
 * 从缓存复制远程技能到输出目录
 */
function copyRemoteSkillsFromCache(manifestSkills, outputLock) {
  const remoteSkills = manifestSkills.filter((entry) => !entry.local);
  if (remoteSkills.length === 0) return;

  const cacheLock = loadCacheLock();
  const lockedSkills = new Map(cacheLock.skills.map((entry) => [entry.slug, entry]));

  for (const entry of remoteSkills) {
    const cachedDir = join(CACHE_ROOT, entry.slug);
    const targetDir = join(OUTPUT_ROOT, entry.slug);

    if (!existsSync(cachedDir)) {
      throw new Error(`Missing cached skill "${entry.slug}". Run "pnpm run skills:update" first.`);
    }

    rmSync(targetDir, { recursive: true, force: true });
    cpSync(cachedDir, targetDir, { recursive: true, dereference: true, filter: shouldCopySkillFile });
    assertSkillManifest(entry.slug, targetDir);

    const lockedSkill = lockedSkills.get(entry.slug);
    if (!lockedSkill) {
      throw new Error(`Missing cache lock entry for skill "${entry.slug}". Run "pnpm run skills:update" first.`);
    }

    outputLock.skills.push({
      ...lockedSkill,
      // info 内容哈希供运行时「差异即更新」比对
      contentHash: computeSkillContentHash(targetDir),
    });
    console.log(`   OK (cache) ${entry.slug}`);
  }
}

/**
 * 复制本地技能到输出目录
 */
function copyLocalSkillsToOutput(outputLock) {
  const localSkills = scanLocalSkills();
  if (localSkills.length === 0) {
    console.log('\n📦 未发现本地技能（src/skills/ 为空或不存在）');
    return;
  }

  console.log(`\n📦 发现 ${localSkills.length} 个本地技能，开始复制...`);
  for (const { slug, sourceDir } of localSkills) {
    const targetDir = join(OUTPUT_ROOT, slug);

    rmSync(targetDir, { recursive: true, force: true });
    cpSync(sourceDir, targetDir, { recursive: true, dereference: true, filter: shouldCopySkillFile });
    assertSkillManifest(slug, targetDir);

    outputLock.skills.push({
      slug,
      version: 'local',
      source: 'local',
      sourceDir,
      // info 内容哈希供运行时「差异即更新」比对
      contentHash: computeSkillContentHash(targetDir),
    });

    console.log(`   OK (local) ${slug}`);
  }
  console.log(`✅ 本地技能复制完成`);
}

console.log('Bundling preinstalled skills...');

if (process.env.SKIP_PREINSTALLED_SKILLS === '1') {
  console.log('⏭  SKIP_PREINSTALLED_SKILLS=1 set, skipping skills bundle.');
  process.exit(0);
}

const manifestSkills = loadManifest();

if (SHOULD_UPDATE_CACHE) {
  await updateRemoteSkillsCache(manifestSkills);
} else {
  console.log('Using cached preinstalled skills. Run "pnpm run skills:update" to refresh.');
}

prepareOutputRoot();

const outputLock = {
  generatedAt: new Date().toISOString(),
  skills: [],
};

copyRemoteSkillsFromCache(manifestSkills, outputLock);
copyLocalSkillsToOutput(outputLock);

writeFileSync(join(OUTPUT_ROOT, '.preinstalled-lock.json'), `${JSON.stringify(outputLock, null, 2)}\n`, 'utf8');
console.log(`Preinstalled skills ready: ${OUTPUT_ROOT}`);
