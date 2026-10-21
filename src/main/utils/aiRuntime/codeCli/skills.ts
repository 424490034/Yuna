// info 编程 CLI 内置技能同步（随工具安装写入、随卸载移除）
// info 技能写入该 CLI 实际读取的技能目录，使其能发现「把任务委派给本工具」的能力说明
// info 归属校验：写入时落归属标记，卸载时只有标记匹配才删除，避免误删用户自建同名技能

import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { app } from 'electron';

import type { BinaryApplication } from '../../../../shared/types/binary';
import type { CodeCliToolPreset } from '../../../../shared/types/codeCli';
import { CODE_CLI_TOOL_PRESETS } from '../../../../shared/data/presets/codeCliTools';
import { BinaryManager } from '../../binary/BinaryManager';
import { getCliSkillDir } from './cliSkillDirs';

// info 技能归属标记文件名（记录命名空间与内容指纹）
const OWNER_MARKER_FILE = '.yuan-skill.json';

// info 内置技能资源目录名
const BUILTIN_SKILL_ROOT = 'code-cli-skills';

/** 解析内置技能资源根目录（打包后在 resourcesPath/resources 下，开发态在 appPath/resources 下） */
function getBuiltinSkillRoot(): string {
  if (app.isPackaged && process.resourcesPath) {
    return join(process.resourcesPath, 'resources', BUILTIN_SKILL_ROOT);
  }
  return join(app.getAppPath(), 'resources', BUILTIN_SKILL_ROOT);
}

// info 归属标记内容
interface SkillOwnerMarker {
  namespace: string;
  contentHash: string;
}

/** 计算目录内容指纹（仅统计 SKILL.md，技能模板为单文件） */
function computeSkillHash(skillMd: string): string {
  return createHash('sha256').update(skillMd, 'utf8').digest('hex');
}

/** 读取归属标记（不存在或损坏返回 null） */
async function readOwnerMarker(skillDir: string): Promise<SkillOwnerMarker | null> {
  try {
    const raw = await fs.readFile(join(skillDir, OWNER_MARKER_FILE), 'utf8');
    const parsed = JSON.parse(raw) as Partial<SkillOwnerMarker>;
    if (typeof parsed.namespace !== 'string' || typeof parsed.contentHash !== 'string') {
      return null;
    }
    return { namespace: parsed.namespace, contentHash: parsed.contentHash };
  } catch {
    return null;
  }
}

/** 判断目录是否存在 */
async function dirExists(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

/**
 * 安装/刷新单个 CLI 的内置技能。
 * - 未配置技能目录或资源缺失时跳过（不臆造路径）
 * - 归属不匹配时拒绝覆盖（目录属于用户自建技能）
 * - 内容未变化时跳过写盘
 * 返回是否发生了写入。
 */
export async function installCliSkill(preset: CodeCliToolPreset): Promise<boolean> {
  const folderName = preset.skillFolderName;
  const namespace = preset.skillNamespace;
  if (!folderName || !namespace) return false;

  const targetRoot = getCliSkillDir(preset.id);
  if (!targetRoot) return false;

  const sourceDir = join(getBuiltinSkillRoot(), folderName);
  let skillMd: string;
  try {
    skillMd = await fs.readFile(join(sourceDir, 'SKILL.md'), 'utf8');
  } catch {
    // info 资源缺失视为未提供该工具的技能模板（不阻断安装流程）
    return false;
  }

  const targetDir = join(targetRoot, folderName);
  const contentHash = computeSkillHash(skillMd);
  const marker = await readOwnerMarker(targetDir);

  // info 目录已存在但归属不符：用户自建同名技能，拒绝覆盖
  if ((await dirExists(targetDir)) && (!marker || marker.namespace !== namespace)) {
    return false;
  }
  // info 内容未变化：跳过写盘
  if (marker && marker.contentHash === contentHash) return false;

  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(join(targetDir, 'SKILL.md'), skillMd, 'utf8');
  const nextMarker: SkillOwnerMarker = { namespace, contentHash };
  await fs.writeFile(
    join(targetDir, OWNER_MARKER_FILE),
    `${JSON.stringify(nextMarker, null, 2)}\n`,
    'utf8',
  );
  return true;
}

/**
 * 卸载单个 CLI 的内置技能。
 * 仅当归属标记匹配时才删除；标记缺失或命名空间不符视为用户资产，保持不动。
 * 返回是否发生了删除。
 */
export async function uninstallCliSkill(preset: CodeCliToolPreset): Promise<boolean> {
  const folderName = preset.skillFolderName;
  const namespace = preset.skillNamespace;
  if (!folderName || !namespace) return false;

  const targetRoot = getCliSkillDir(preset.id);
  if (!targetRoot) return false;

  const targetDir = join(targetRoot, folderName);
  const marker = await readOwnerMarker(targetDir);
  if (!marker || marker.namespace !== namespace) return false;

  // info 技能目录仅包含本应用写入的内容，整体移除
  await fs.rm(targetDir, { recursive: true, force: true });
  return true;
}

/**
 * 按工具应用事实对账技能状态：
 * - applied：安装/刷新技能
 * - absent：移除技能
 * - broken / unknown：保持不动（状态不确定时不做破坏性操作）
 */
export async function reconcileCliSkill(
  preset: CodeCliToolPreset,
  fact: BinaryApplication | undefined,
): Promise<void> {
  if (!preset.skillFolderName) return;
  if (!fact) return;
  if (fact.status === 'applied') {
    await installCliSkill(preset);
    return;
  }
  if (fact.status === 'absent') {
    await uninstallCliSkill(preset);
  }
}

/**
 * 对账全部 CLI 的技能状态（启动时与安装/卸载后调用）。
 * 单项失败不影响其余工具。
 */
export async function reconcileCliSkills(): Promise<void> {
  const presets = CODE_CLI_TOOL_PRESETS.filter(
    (preset) => preset.skillFolderName !== undefined,
  );
  if (presets.length === 0) return;

  let snapshots: Record<string, { fact: BinaryApplication }>;
  try {
    snapshots = await BinaryManager.getToolSnapshots();
  } catch {
    // info 事实快照不可用时不做任何改动（避免误删）
    return;
  }

  for (const preset of presets) {
    try {
      await reconcileCliSkill(preset, snapshots[preset.id]?.fact);
    } catch {
      // info 单个工具同步失败不阻断其余工具
    }
  }
}

/** 供测试与排障：暴露技能目录解析（未登记返回 null） */
export function resolveCliSkillTargetDir(preset: CodeCliToolPreset): string | null {
  if (!preset.skillFolderName) return null;
  const root = getCliSkillDir(preset.id);
  return root ? join(root, preset.skillFolderName) : null;
}

// info 目录辅助函数导出（避免测试重复实现）
export { dirExists };
