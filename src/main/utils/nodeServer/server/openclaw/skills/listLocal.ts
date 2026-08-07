// info 本地技能扫描 API handler
// info 包装 local-skill-service 的 listLocalSkills,返回 5 级来源完整技能列表
// info 供 Composer 快速面板按来源分组展示内置/已安装/项目级 skills

import { listLocalSkills } from '../../../../openclaw/services/skills/local-skill-service';

// info 获取本地技能列表(5 级来源:项目工作区/项目级/个人/已安装/内置)
// info 可选 workspacePath 参数:指定项目时优先返回该项目 .claude/skills 与 skills 目录的技能
export default async function ({
  requestBody,
}: {
  requestBody: { body: { workspacePath?: string } };
}) {
  const workspacePath = requestBody?.body?.workspacePath;
  try {
    const skills = await listLocalSkills(workspacePath);
    return { success: true, skills };
  } catch (error) {
    return {
      success: false,
      skills: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
