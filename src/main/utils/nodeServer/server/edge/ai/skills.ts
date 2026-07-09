import type { LogicFuncProps } from '../../../router';
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import type { OpenClawSkill } from '../../../../aiRuntime/core/types';
import { aiLogger } from '../../../../logger';

// info Skills 查询请求
export interface EdgeSkillsRequest {
  // info 按 slug 过滤（可选，空则返回全部）
  slugs?: string[];
}

// info Skills 查询响应
export interface EdgeSkillsResponse {
  // info Skill 列表
  skills: OpenClawSkill[];
}

type EdgeSkillsProps = LogicFuncProps<EdgeSkillsResponse, EdgeSkillsRequest>;

// info 查询 Edge AI 可用 Skills
export default async function (requestData: EdgeSkillsProps) {
  const {
    requestBody: { body },
  } = requestData;

  try {
    const agent = getEdgeAiAgent();
    let skills = await agent.getAvailableSkills();

    // info 按 slug 过滤
    if (body.slugs && body.slugs.length > 0) {
      const slugSet = new Set(body.slugs);
      skills = skills.filter((s) => slugSet.has(s.slug));
    }

    aiLogger.info(`[edge/AI/skills] 查询 Skills: count=${skills.length}`);

    return { data: { skills } };
  } catch (error) {
    aiLogger.error(`[edge/AI/skills] 查询失败: ${String(error)}`);

    return { data: { skills: [] } };
  }
}
