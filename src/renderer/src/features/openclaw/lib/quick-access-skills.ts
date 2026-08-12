/**
 * 获取快捷技能列表（用于对话输入框 / 定时任务消息框的技能提示）
 * 走后端 nodeServer 接口 /openclaw/skills/quick-access
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { openClawRequest } from './openclaw-request';
import type { QuickAccessSkill } from '../types/skill';

/**
 * 获取快捷技能
 * @param input - 可选的工作区 / Agent 目录限定
 * @returns 快捷技能列表响应
 */
export async function fetchQuickAccessSkills(input: {
  workspace?: string;
  agentDir?: string;
}): Promise<{ success: boolean; skills?: QuickAccessSkill[]; error?: string }> {
  return openClawRequest<{ success: boolean; skills?: QuickAccessSkill[]; error?: string }>({
    url: NodeIPCServerUrl.OpenClawSkillsQuickAccess,
    method: 'post',
    data: input,
  });
}
