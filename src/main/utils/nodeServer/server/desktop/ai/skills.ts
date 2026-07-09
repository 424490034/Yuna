import type { LogicFuncProps } from '../../../router';
import { getDesktopAiAgent } from '../../../../aiRuntime/agents/DesktopAiAgent';
import type { OpenClawSkill } from '../../../../aiRuntime/core/types';
import { aiLogger } from '../../../../logger';

// info 桌面 Skills 查询响应
interface DesktopSkillsResponse {
  // info Skill 列表
  skills: OpenClawSkill[];
}

type DesktopSkillsProps = LogicFuncProps<DesktopSkillsResponse, Record<string, never>>;

// info 查询桌面场景可用 Skills
export default async function (_requestData: DesktopSkillsProps) {
  try {
    const agent = getDesktopAiAgent();
    const skills = await agent.getAvailableSkills();

    aiLogger.info(`[desktop/AI/skills] 查询 Skills: count=${skills.length}`);

    return { data: { skills } };
  } catch (error) {
    aiLogger.error(`[desktop/AI/skills] 查询失败: ${String(error)}`);

    return { data: { skills: [] } };
  }
}
