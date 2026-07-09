import type { LogicFuncProps } from '../../../router';
import { getWallpaperAiAgent } from '../../../../aiRuntime/agents/WallpaperAiAgent';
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
    const agent = getWallpaperAiAgent();
    const skills = await agent.getAvailableSkills();

    aiLogger.info(`[wallpaper/AI/skills] 查询 Skills: count=${skills.length}`);

    return { data: { skills } };
  } catch (error) {
    aiLogger.error(`[wallpaper/AI/skills] 查询失败: ${String(error)}`);

    return { data: { skills: [] } };
  }
}
