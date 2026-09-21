// info 构建壁纸场景的系统提示词
// info 提示词主体从 prompts/system_prompt.md 导入（XML 标签结构，采用 page-agent 风格）

// info 静态提示词主体
import systemPromptMd from './prompts/system_prompt.md?raw';

import type { OpenClawSkill } from '../../core/types';
import { buildSkillsPromptFragment } from '../../core/skillLoader';

/**
 * 构建 Wallpaper 系统提示词
 * @param skills - 可用技能列表
 * @returns 完整的系统提示词字符串
 */
export function buildWallpaperSystemPrompt(skills?: OpenClawSkill[]): string {
  // info 技能片段
  const skillsPrompt = skills ? buildSkillsPromptFragment(skills) : '';

  return `${systemPromptMd}${skillsPrompt}`;
}
