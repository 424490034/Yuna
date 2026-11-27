/**
 * 预装技能产物新鲜度判定与开发态自动重建。
 *
 * 运行时部署源按优先级解析（resources/preinstalled-skills → build/preinstalled-skills
 * → src/skills 兜底）。打包产物不入库，开发态不会自动刷新；src/skills 下新增或修改的
 * 技能因此不会进入部署目录，模型索引里也就看不到它们。
 *
 * 判定口径：输入快照指纹比对。指纹覆盖本地技能源全部文件（相对路径 + 大小 + 修改时间）、
 * 预装清单、远程技能缓存锁定文件；重建成功后把指纹写入产物目录，下次启动直接比对。
 * 不用「修改时间大小比较」是因为时钟单调性不可靠：文件时间戳晚于重建时刻（网络盘、
 * 时钟偏移、git checkout 保留旧时间）会让产物永远判定为陈旧；快照比对没有该前提。
 *
 * 另设两项结构校验，覆盖指纹感知不到的场景：
 * - 完整性：锁定文件登记的每个技能都须有 SKILL.md（产物被手工清理）；
 * - 孤儿：产物技能必须仍由本地技能源或远程缓存供给（技能已从源删除）。
 *
 * 纯 node 依赖，不引 electron，便于构建工具与单元测试共用。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

/** 预装技能产物锁定文件名（记录各技能内容哈希与版本） */
const OUTPUT_LOCK_FILENAME = '.preinstalled-lock.json';

/** 产物目录下记录输入指纹的文件名 */
const OUTPUT_FINGERPRINT_FILENAME = '.skills-input-fingerprint';

/** 预装技能目录结构（各路径均由仓库根派生） */
export interface PreinstalledSkillsLayout {
  /** 本地技能源目录：src/skills */
  srcSkillsRoot: string;
  /** 预装清单：resources/skills/preinstalled-manifest.json */
  manifestPath: string;
  /** 远程技能缓存目录：build/.preinstalled-skills-cache */
  cacheRoot: string;
  /** 远程技能缓存锁定文件 */
  cacheLockPath: string;
  /** 产物目录：build/preinstalled-skills */
  outputRoot: string;
  /** 产物锁定文件 */
  outputLockPath: string;
  /** 产物输入指纹文件 */
  outputFingerprintPath: string;
  /** 打包脚本：scripts/bundle-preinstalled-skills.mjs */
  bundleScriptPath: string;
}

/** 产物状态评估结果 */
export interface PreinstalledOutputState {
  /** 产物是否可直接复用 */
  fresh: boolean;
  /** 判定为陈旧的原因（fresh 为 true 时为空） */
  reasons: string[];
  /** 是否具备重建条件（远程技能缓存齐备） */
  rebuildable: boolean;
}

/** 同步结果 */
export interface PreinstalledSyncResult {
  /** 是否执行了重建 */
  rebuilt: boolean;
  /** 未重建时的说明（已新鲜、不可重建或失败原因） */
  detail: string;
}

/**
 * 由仓库根派生预装技能目录结构。
 * @param repoRoot 仓库根绝对路径
 * @returns 目录结构
 */
export function resolvePreinstalledSkillsLayout(repoRoot: string): PreinstalledSkillsLayout {
  const cacheRoot = path.join(repoRoot, 'build', '.preinstalled-skills-cache');
  const outputRoot = path.join(repoRoot, 'build', 'preinstalled-skills');
  return {
    srcSkillsRoot: path.join(repoRoot, 'src', 'skills'),
    manifestPath: path.join(repoRoot, 'resources', 'skills', 'preinstalled-manifest.json'),
    cacheRoot,
    cacheLockPath: path.join(cacheRoot, OUTPUT_LOCK_FILENAME),
    outputRoot,
    outputLockPath: path.join(outputRoot, OUTPUT_LOCK_FILENAME),
    outputFingerprintPath: path.join(outputRoot, OUTPUT_FINGERPRINT_FILENAME),
    bundleScriptPath: path.join(repoRoot, 'scripts', 'bundle-preinstalled-skills.mjs'),
  };
}

/** 读取文件状态（缺失返回 null） */
function readStat(filePath: string): fs.Stats | null {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

/**
 * 列出目录内全部文件（递归），按相对路径排序保证跨平台一致。
 * @param root 目录
 * @returns 相对路径列表；目录不存在时返回空数组
 */
function listRelativeFiles(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  const walk = (dir: string, rel: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, nextRel);
      } else if (entry.isFile()) {
        files.push(nextRel);
      }
    }
  };
  walk(root, '');
  return files.sort();
}

/**
 * 计算输入快照指纹。
 *
 * 本地技能按「相对路径 + 大小 + 修改时间」参与哈希：读取 stat 而非全文，
 * 大批量脚本资源（office 四件套含上千 schema 文件）下开销可控；文件增删改名
 * 会改变路径集合，内容变更会改变大小或修改时间，均能被感知。
 *
 * @param layout 目录结构
 * @returns sha256 十六进制指纹
 */
export function computeSkillsInputFingerprint(layout: PreinstalledSkillsLayout): string {
  const hash = crypto.createHash('sha256');
  for (const rel of listRelativeFiles(layout.srcSkillsRoot)) {
    const stat = readStat(path.join(layout.srcSkillsRoot, rel));
    hash.update(`src:${rel}:${stat?.size ?? 0}:${stat?.mtimeMs ?? 0}\0`);
  }
  // info 清单决定打包哪些技能，远程缓存锁决定远程技能取哪个版本
  for (const [tag, file] of [
    ['manifest', layout.manifestPath],
    ['cache', layout.cacheLockPath],
  ] as const) {
    const stat = readStat(file);
    hash.update(`${tag}:${stat?.size ?? 0}:${stat?.mtimeMs ?? 0}\0`);
  }
  return hash.digest('hex');
}

/** 读取锁定文件登记的技能 slug 列表（文件缺失或损坏返回空数组） */
function readLockedSlugs(lockPath: string): string[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf-8')) as {
      skills?: Array<{ slug?: string }>;
    };
    return (parsed.skills ?? [])
      .map((entry) => entry.slug?.trim())
      .filter((slug): slug is string => Boolean(slug));
  } catch {
    return [];
  }
}

/**
 * 列出目录下的技能子目录名（仅含带 SKILL.md 的目录）。
 * @param root 目录
 * @returns 技能 slug 列表
 */
function listLocalSkillSlugs(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(root, name, 'SKILL.md')));
}

/**
 * 读取产物记录的输入指纹（文件缺失返回 null）。
 * @param layout 目录结构
 * @returns 记录的指纹
 */
function readRecordedFingerprint(layout: PreinstalledSkillsLayout): string | null {
  try {
    return fs.readFileSync(layout.outputFingerprintPath, 'utf-8').trim() || null;
  } catch {
    return null;
  }
}

/**
 * 评估产物状态。
 * @param layout 目录结构
 * @returns 是否新鲜、陈旧原因、是否可重建
 */
export function evaluatePreinstalledOutput(
  layout: PreinstalledSkillsLayout,
): PreinstalledOutputState {
  const reasons: string[] = [];
  // info 远程技能缓存齐备才可重建：缺失时重建会先清空产物再失败，必须禁止
  const rebuildable = fs.existsSync(layout.cacheRoot) && fs.existsSync(layout.cacheLockPath);

  if (!fs.existsSync(layout.outputRoot)) {
    reasons.push('产物目录不存在');
    return { fresh: false, reasons, rebuildable };
  }

  const outputSlugs = readLockedSlugs(layout.outputLockPath);
  if (outputSlugs.length === 0) {
    reasons.push('产物缺少锁定文件或未登记技能');
    return { fresh: false, reasons, rebuildable };
  }

  // info 完整性：锁定文件登记的每个技能都须有 SKILL.md
  const missingDirs = outputSlugs.filter(
    (slug) => !fs.existsSync(path.join(layout.outputRoot, slug, 'SKILL.md')),
  );
  if (missingDirs.length > 0) {
    reasons.push(`产物缺少技能目录：${missingDirs.join(',')}`);
  }

  // info 孤儿：产物技能必须仍由本地技能源或远程缓存供给
  const localSlugs = new Set(listLocalSkillSlugs(layout.srcSkillsRoot));
  const cachedSlugs = new Set(readLockedSlugs(layout.cacheLockPath));
  const orphaned = outputSlugs.filter((slug) => !localSlugs.has(slug) && !cachedSlugs.has(slug));
  if (orphaned.length > 0) {
    reasons.push(`产物含已移除技能：${orphaned.join(',')}`);
  }

  // info 输入与上次构建时不一致
  const recorded = readRecordedFingerprint(layout);
  if (recorded === null) {
    reasons.push('产物缺少输入指纹记录');
  } else if (recorded !== computeSkillsInputFingerprint(layout)) {
    reasons.push('本地技能源或清单已变更');
  }

  return { fresh: reasons.length === 0, reasons, rebuildable };
}

/** 重建执行器签名（测试可注入） */
export type PreinstalledRebuildRunner = (layout: PreinstalledSkillsLayout) => void;

/** 默认重建执行器：以当前 node 运行打包脚本，输出直通父进程 */
const defaultRebuildRunner: PreinstalledRebuildRunner = (layout) => {
  execFileSync(process.execPath, [layout.bundleScriptPath], {
    stdio: 'inherit',
    cwd: path.dirname(path.dirname(layout.bundleScriptPath)),
  });
};

/**
 * 写入输入指纹（重建成功后调用，供下次启动比对）。
 * @param layout 目录结构
 */
function writeRecordedFingerprint(layout: PreinstalledSkillsLayout): void {
  fs.writeFileSync(layout.outputFingerprintPath, `${computeSkillsInputFingerprint(layout)}\n`, 'utf-8');
}

/**
 * 产物陈旧时重建。
 * @param layout 目录结构
 * @param runner 重建执行器（缺省调用打包脚本）
 * @returns 重建结果说明
 */
export function syncPreinstalledSkillsIfStale(
  layout: PreinstalledSkillsLayout,
  runner: PreinstalledRebuildRunner = defaultRebuildRunner,
): PreinstalledSyncResult {
  const state = evaluatePreinstalledOutput(layout);
  if (state.fresh) {
    return { rebuilt: false, detail: '产物已是最新' };
  }
  if (!state.rebuildable) {
    // info 缓存缺失时重建会清空产物且无法复原，只能提示手工补齐
    return {
      rebuilt: false,
      detail:
        `产物陈旧（${state.reasons.join('；')}），但远程技能缓存缺失，已跳过重建。` +
        '请先执行 pnpm run skills:update',
    };
  }
  try {
    runner(layout);
  } catch (error) {
    return {
      rebuilt: false,
      detail: `产物重建失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  // info 重建完成后落指纹：快照比对不依赖时钟，避免时间戳晚于构建时刻导致的永久陈旧
  try {
    writeRecordedFingerprint(layout);
  } catch (error) {
    return {
      rebuilt: true,
      detail: `已重建但指纹写入失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const after = evaluatePreinstalledOutput(layout);
  return {
    rebuilt: true,
    detail: after.fresh
      ? `已重建预装技能产物（原因：${state.reasons.join('；')}）`
      : `重建后仍判定陈旧：${after.reasons.join('；')}`,
  };
}
