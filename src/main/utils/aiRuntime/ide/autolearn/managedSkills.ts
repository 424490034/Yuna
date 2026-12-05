/**
 * managedSkills — 受管技能文件写入
 *
 * 口径：
 * - 受管技能写入独立库（`.yuna/managed-skills/<slug>/SKILL.md`），与手写技能目录
 *   物理隔离，自动管理永不触碰用户手写技能；
 * - 仅允许创建新文件或覆盖既有受管文件，绝不改写用户手写技能；
 * - 原子写入（临时文件 + rename），失败抛出由调用方降级告警；
 * - 符号链接边界：根可指向现存目录；断链/非目录与技能目录/SKILL.md 链接一律拒绝。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  assertManagedSkillSlug,
  isManagedSkillContent,
  renderManagedSkill,
  type ManagedSkillDraft,
} from './autolearnCore';
import { evaluateSkillPackageGate } from '../skills/skillScriptGateCore';

/** 受管技能独立库相对目录（与手写技能目录物理隔离，自动管理永不触碰用户技能） */
export const MANAGED_SKILLS_DIR = path.join('.yuna', 'managed-skills');

/** 手写技能库相对目录（受管技能不写入此目录） */
export const WORKSPACE_SKILLS_DIR = path.join('.yuna', 'skills');

/** 受管技能写入结果 */
export interface ManagedSkillWriteResult {
  /** 技能标识 */
  slug: string;
  /** 写入文件绝对路径 */
  filePath: string;
  /** 是否覆盖既有受管文件 */
  updated: boolean;
  /** 内容是否实质变化（新增或正文/描述变化；仅写入时间戳变化视为未变） */
  changed: boolean;
}

/**
 * 解析受管技能库根目录（独立目录，写入面只允许落在此根内）。
 * @param workspaceRoot 工作区根
 */
export function resolveManagedSkillsRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, MANAGED_SKILLS_DIR);
}

/**
 * 解析手写技能库根目录（只读发现 + 同名冲突判定用，受管写入不落此目录）。
 * @param workspaceRoot 工作区根
 */
export function resolveWorkspaceSkillsRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, WORKSPACE_SKILLS_DIR);
}

/** 判断错误是否为 ENOENT */
function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

/**
 * 判定手写技能库中已被同名技能占用。
 * 受管技能入场优先级最低，同名项永远无法被模型选中，写入前必须拦截。
 * @param workspaceRoot 工作区根
 * @param slug 技能标识
 */
export async function hasAuthoredSkill(workspaceRoot: string, slug: string): Promise<boolean> {
  const raw = await fs
    .readFile(path.join(resolveWorkspaceSkillsRoot(workspaceRoot), slug, 'SKILL.md'), 'utf8')
    .catch(() => null);
  return raw !== null && !isManagedSkillContent(raw);
}

/**
 * 校验技能库根边界：根为符号链接时只允许解析到现存目录；
 * 断链或指向非目录没有明确写入目标，直接拒绝。
 */
async function assertSkillsRootSafe(skillsRoot: string): Promise<void> {
  const rootStat = await fs.lstat(skillsRoot).catch((error) => {
    if (isEnoent(error)) return null;
    throw error;
  });
  if (!rootStat?.isSymbolicLink()) {
    return;
  }
  const targetStat = await fs.stat(skillsRoot).catch((error) => {
    if (isEnoent(error)) {
      throw new Error(`技能库根目录 ${skillsRoot} 是断链符号链接，拒绝写入`);
    }
    throw error;
  });
  if (!targetStat.isDirectory()) {
    throw new Error(`技能库根目录 ${skillsRoot} 指向非目录，拒绝写入`);
  }
}

/**
 * 校验技能目录真实存在形态：符号链接目录会让写入逃出技能库根，
 * 必须在拼接 SKILL.md 之前拒绝。
 */
async function assertSkillDirSafe(skillDir: string, slug: string): Promise<void> {
  const dirStat = await fs.lstat(skillDir).catch((error) => {
    if (isEnoent(error)) return null;
    throw error;
  });
  if (dirStat?.isSymbolicLink()) {
    throw new Error(`受管技能 ${slug} 目录是符号链接，拒绝写入技能库外`);
  }
}

/**
 * 校验 SKILL.md 可安全覆盖：符号链接会读到库外内容，
 * 硬链接可能与用户手写文件共享 inode，均拒绝。
 */
async function assertSkillFileSafe(filePath: string, slug: string): Promise<boolean> {
  const fileStat = await fs.lstat(filePath).catch((error) => {
    if (isEnoent(error)) return null;
    throw error;
  });
  if (!fileStat) {
    return false;
  }
  if (fileStat.isSymbolicLink()) {
    throw new Error(`受管技能 ${slug} 的 SKILL.md 是符号链接，拒绝覆盖`);
  }
  if (fileStat.nlink > 1) {
    throw new Error(`受管技能 ${slug} 的 SKILL.md 存在硬链接，拒绝覆盖可能属于用户手写的文件`);
  }
  return true;
}

/** 去除每次写入都会变化的元数据行，用于判定内容是否实质变化 */
function stripVolatileSkillFields(content: string): string {
  return content.replace(/^created_at:.*$/gm, '');
}

/** 原子写入受管技能文件（拒绝覆盖用户手写技能与链接逃逸） */
export async function writeManagedSkill(params: {
  workspaceRoot: string;
  draft: ManagedSkillDraft;
}): Promise<ManagedSkillWriteResult> {
  const slug = assertManagedSkillSlug(params.draft.slug);
  // info 写入根固定为独立受管库（与手写技能目录物理隔离，自动管理无法触碰用户技能）
  const skillsRoot = resolveManagedSkillsRoot(params.workspaceRoot);
  // info 手写技能占名时拒绝：受管技能入场最末，同名项永远无法被模型选中，写入徒增不可用文件
  if (await hasAuthoredSkill(params.workspaceRoot, slug)) {
    throw new Error(`技能 ${slug} 已存在手写版本，拒绝覆盖`);
  }
  await assertSkillsRootSafe(skillsRoot);
  const skillDir = path.join(skillsRoot, slug);
  await assertSkillDirSafe(skillDir, slug);
  const filePath = path.join(skillDir, 'SKILL.md');
  const content = renderManagedSkill({ ...params.draft, slug });
  // info 自动学习只生成 SKILL.md，不安装任何脚本/命令/安装钩子；出现声明即按 unsupported 拒绝
  const gate = evaluateSkillPackageGate({ files: [], skillMds: [content] });
  if (gate.requiresApproval) {
    throw new Error('受管技能不支持脚本、命令或安装钩子（unsupported）');
  }
  let updated = false;
  let changed = true;
  if (await assertSkillFileSafe(filePath, slug)) {
    const existing = await fs.readFile(filePath, 'utf8');
    if (!isManagedSkillContent(existing)) {
      throw new Error(`技能 ${slug} 已存在且非受管来源，拒绝覆盖`);
    }
    updated = true;
    // info 仅写入时间戳变化时视为未变化，跳过无意义重写与技能清单刷新
    changed =
      stripVolatileSkillFields(existing) !== stripVolatileSkillFields(content);
    if (!changed) {
      return { slug, filePath, updated, changed };
    }
  }
  await fs.mkdir(skillDir, { recursive: true });
  // info 目录可能在 lstat 后被换成链接：落盘前复核真实形态
  await assertSkillDirSafe(skillDir, slug);
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tmpPath, content, 'utf8');
    await fs.rename(tmpPath, filePath);
  } catch (error) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
  return { slug, filePath, updated, changed };
}

/** 列举当前工作区受管技能 slug（读独立受管库；跳过符号链接目录） */
export async function listManagedSkillSlugs(workspaceRoot: string): Promise<string[]> {
  const skillsRoot = resolveManagedSkillsRoot(workspaceRoot);
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(skillsRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
  const slugs: string[] = [];
  for (const slug of entries) {
    const raw = await fs
      .readFile(path.join(skillsRoot, slug, 'SKILL.md'), 'utf8')
      .catch(() => null);
    if (raw !== null && isManagedSkillContent(raw)) {
      slugs.push(slug);
    }
  }
  return slugs.sort();
}

/** 已完成旧位置迁移的工作区根（进程级一次性标记，避免每轮 prep 全量扫盘） */
const migratedRoots = new Set<string>();

/**
 * 迁移旧位置（.yuna/skills）中的受管技能到独立受管库（幂等）：
 * 仅移动 frontmatter 标记为受管的目录，手写技能原样保留；
 * 受管库已有同名新版本时清理旧位置副本（避免 workspace 源遮挡受管源）。
 * 每个工作区根只完整扫描一次，后续调用直接返回空列表。
 * @param workspaceRoot 工作区根
 * @returns 本次实际迁移的 slug 列表
 */
export async function migrateLegacyManagedSkills(workspaceRoot: string): Promise<string[]> {
  if (migratedRoots.has(workspaceRoot)) {
    return [];
  }
  const legacyRoot = resolveWorkspaceSkillsRoot(workspaceRoot);
  const managedRoot = resolveManagedSkillsRoot(workspaceRoot);
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(legacyRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => entry.name);
  } catch {
    // info 旧目录不存在（全新工作区）：无需迁移，标记完成避免重复探测
    migratedRoots.add(workspaceRoot);
    return [];
  }
  const migrated: string[] = [];
  let failed = false;
  for (const slug of entries) {
    const legacyFile = path.join(legacyRoot, slug, 'SKILL.md');
    const raw = await fs.readFile(legacyFile, 'utf8').catch(() => null);
    // info 只迁移受管内容：手写技能一律不动
    if (raw === null || !isManagedSkillContent(raw)) {
      continue;
    }
    const targetDir = path.join(managedRoot, slug);
    const targetFile = path.join(targetDir, 'SKILL.md');
    // info 目标已存在：新版本已在受管库，清理旧位置副本避免 workspace 源遮挡受管源
    if (await fs.access(targetFile).then(() => true).catch(() => false)) {
      // info 仅清理受管内容的旧副本（手写内容已在上面 continue 跳过），失败留待下轮
      await fs.rm(path.join(legacyRoot, slug), { recursive: true, force: true }).catch(() => {
        failed = true;
      });
      continue;
    }
    try {
      await fs.mkdir(managedRoot, { recursive: true });
      // info 受管库根若为符号链接，只允许解析到现存目录（与写入同一边界）
      await assertSkillsRootSafe(managedRoot);
      await fs.rename(path.join(legacyRoot, slug), targetDir);
      migrated.push(slug);
    } catch {
      // info 跨卷等 rename 失败：降级为复制后删除源目录
      try {
        await fs.cp(path.join(legacyRoot, slug), targetDir, { recursive: true });
        await fs.rm(path.join(legacyRoot, slug), { recursive: true, force: true });
        migrated.push(slug);
      } catch {
        // info 迁移失败：旧位置仍可被发现层扫描到，不影响可用性；下轮重试
        failed = true;
      }
    }
  }
  if (!failed) {
    migratedRoots.add(workspaceRoot);
  }
  return migrated;
}
