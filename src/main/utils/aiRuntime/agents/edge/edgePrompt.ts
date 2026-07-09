// info 构建 Edge 浏览器场景的系统提示词（F37 重构，page-agent 自循环模式）
// info 核心机制：每步自动感知页面状态 + 模型输出 JSON action + dispatch 执行
// info 提示词主体从 prompts/system_prompt.md 导入，动态部分（tabUrl、skills）在此拼接

// info 静态提示词主体（XML 标签结构，对齐 page-agent system_prompt.md 风格）
import systemPromptMd from './prompts/system_prompt.md?raw';

import type { OpenClawSkill } from '../../core/types';
import { buildSkillsPromptFragment } from '../../core/skillLoader';

/**
 * 构建 Edge 系统提示词
 * @param skills - 可用技能列表
 * @param tabUrl - 当前标签页 URL（可选）
 * @returns 完整的系统提示词字符串
 */
export function buildEdgeSystemPrompt(
  skills?: OpenClawSkill[],
  tabUrl?: string,
): string {
  // info 当前标签页上下文
  const contextPrompt = tabUrl
    ? `\n\n<current_tab>\n用户正在浏览: ${tabUrl}\n</current_tab>`
    : '';

  // info 技能片段
  const skillsPrompt = skills ? buildSkillsPromptFragment(skills) : '';

  return `${systemPromptMd}${contextPrompt}${skillsPrompt}`;
}
