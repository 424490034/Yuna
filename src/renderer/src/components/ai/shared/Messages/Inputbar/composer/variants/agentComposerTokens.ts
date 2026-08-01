// info Agent Composer Token 工具函数
// info 提供 Agent 场景下的文件/知识库/技能 Token 生成与过滤

import type { ComposerDraftToken } from '../types';

import {
  composerFileTokenId,
  composerKnowledgeBaseTokenId,
  fileToComposerToken,
  getComposerTokenIds,
  knowledgeBaseToComposerToken,
} from './shared/composerTokens';

// info 本地技能类型
interface LocalSkill {
  name: string;
  description?: string;
  filename: string;
}

// info Agent 文件 Token 转换（复用共享实现）
export const agentFileToComposerToken = fileToComposerToken;

// info Agent 知识库 Token 转换（复用共享实现）
export const agentKnowledgeBaseToComposerToken = knowledgeBaseToComposerToken;

// info Agent Token ID 集合获取（复用共享实现）
export const getAgentComposerTokenIds = getComposerTokenIds;

// info Agent Composer Token ID 生成器
export const agentComposerTokenId = {
  // info 文件 Token ID
  file: composerFileTokenId,
  // info 知识库 Token ID
  knowledge: composerKnowledgeBaseTokenId,
  // info 技能 Token ID
  skill: (skill: Pick<LocalSkill, 'filename'>) => `skill:${skill.filename}`,
};

// info 将技能转换为 Composer Token
export function agentSkillToComposerToken(skill: LocalSkill): ComposerDraftToken {
  return {
    id: agentComposerTokenId.skill(skill),
    kind: 'skill',
    label: skill.name,
    ...(skill.description && { description: skill.description }),
    promptText: `Use the ${skill.name} skill.`,
    payload: skill,
  };
}