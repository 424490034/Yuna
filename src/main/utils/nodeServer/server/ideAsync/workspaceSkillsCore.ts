/**
 * workspaceSkillsCore — 设置页磁盘技能入口。
 *
 * 扫描口径统一委托 workspaceSkillCatalog（与会话运行时共享同一来源表与 Junction 判定），
 * 不再单独维护一套只覆盖 `.yuna` 与部分兼容目录的扫描逻辑。
 */
import { listWorkspaceDiskSkillsForSettings } from '../../../aiRuntime/ide/skills/workspaceSkillCatalog';

/** 工作区磁盘技能固定目录（相对工作区根） */
export const DISK_SKILLS_DIR = '.yuna/skills';

/** 用户级磁盘技能固定目录（相对用户主目录） */
export const USER_DISK_SKILLS_DIR = '.yuna/skills';

/**
 * 扫描工作区与用户级磁盘技能（统一来源表；项目级优先）
 *
 * @param root 工作区根
 * @returns 设置页磁盘技能条目
 */
export async function listDiskSkills(root: string): Promise<unknown[]> {
  return listWorkspaceDiskSkillsForSettings(root);
}
