import type { LogicFuncProps } from '../../../router';
import { prepareRuntime } from '../../../../aiRuntime/core/prepareRuntime';
import type { OpenClawSkill } from '../../../../aiRuntime/core/types';
import { aiLogger } from '../../../../logger';

// info 壁纸 Skills 查询响应
interface WallpaperSkillsResponse {
  // info Skill 列表
  skills: OpenClawSkill[];
}

type WallpaperSkillsProps = LogicFuncProps<WallpaperSkillsResponse, Record<string, never>>;

// info 查询壁纸场景可用 Skills
export default async function (_requestData: WallpaperSkillsProps) {
  try {
    // info 直接复用运行时准备能力加载全部已启用 Skills（等价于 Agent 默认技能来源）
    const { allSkills } = await prepareRuntime();
    const skills = allSkills;

    aiLogger.info(`[wallpaper/AI/skills] 查询 Skills: count=${skills.length}`);

    return { data: { skills } };
  } catch (error) {
    aiLogger.error(`[wallpaper/AI/skills] 查询失败: ${String(error)}`);

    return { data: { skills: [] } };
  }
}
