// info AI 运行时环境准备工具
// info 所有 AI Agent 调用模型前应调用此函数，确保运行时环境一致
// info 统一管理以下操作：
// info   - 1. 同步 MCP 工具到 ToolRegistry（确保模型可调用 MCP 工具）
// info   - 2. 加载已启用的 Skills 并构建提示词片段（供各 Agent 注入 system prompt）

import { syncMcpToolsToRegistry } from '../mcp/McpToolAdapter';
import { loadInstalledSkills } from '../prompt/installedSkills';
import { buildSkillsIndexFragment } from '../prompt/installedSkillsBridge';
import type { OpenClawSkill } from './types';

// info 运行时准备结果
export interface PrepareRuntimeResult {
  /** info Skills 提示词片段（已拼接好的文本块，空字符串表示无可用 Skill） */
  skillsFragment: string;
  /** info 所有已加载的 Skills（调用方可按 feature 进一步过滤） */
  allSkills: OpenClawSkill[];
}

// info 准备 AI 运行时环境
// info 1. 同步 MCP 工具到 ToolRegistry
// info 2. 加载已启用的 Skills 并构建提示词片段
// info 返回 skillsFragment 供 Agent 注入 system prompt，allSkills 供需要额外过滤的场景使用
export async function prepareRuntime(): Promise<PrepareRuntimeResult> {
  // info 同步 MCP 工具到 ToolRegistry（幂等操作，多次调用安全）
  await syncMcpToolsToRegistry();

  // info 加载 Skills 并构建提示词片段（索引化 + inline_body 全文例外）
  const skills = await loadInstalledSkills();
  const skillsFragment = buildSkillsIndexFragment(skills);

  return { skillsFragment, allSkills: skills };
}
