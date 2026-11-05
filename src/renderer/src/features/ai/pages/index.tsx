import { AiKeys } from '../consts/tabs';
import { SkillManagerPage } from './SkillManager';
import { McpManagerPage } from './McpManager';

export const AiTabPages = {
  [AiKeys.SkillManager]: SkillManagerPage,
  [AiKeys.McpManager]: McpManagerPage,
};
