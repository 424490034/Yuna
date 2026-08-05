import type { PersonalityConfig } from '../../../../types/ai/aikkTypes';
import { generateIdentityMdContent } from '../../../../../openclaw/utils/agent-config';
import { getPersonalityTemplate } from '../constants/personalityTemplates';

/** 构建身份主题描述文本（映射到 OpenClaw identity.theme） */
export function buildIdentityTheme(
  userName: string,
  personality: PersonalityConfig,
): string {
  const template = getPersonalityTemplate(personality.preset);
  const traits =
    personality.preset === 'custom' && personality.customDescription
      ? [personality.customDescription]
      : template.traits;

  return `你是 ${userName} 的 AI 助手，性格${traits.join('、')}。${template.speakingStyle}`;
}

/** 生成 IDENTITY.md 内容（复用 OpenClaw 统一生成逻辑，格式保持一致） */
export function generateIdentityMd(
  petName: string,
  userName: string,
  personality: PersonalityConfig,
): string {
  return generateIdentityMdContent({
    name: petName,
    theme: buildIdentityTheme(userName, personality),
  });
}
