import { AiKeys } from '../consts/tabs';
import { CodeCliPage } from './CodeCli';
import { KnowledgeBase } from './KnowledgeBase';
import { SkillManagerPage } from './SkillManager';
import { McpManagerPage } from './McpManager';
import { LocalModelPage } from './LocalModel';

export const AiTabPages = {
  [AiKeys.CodeCli]: CodeCliPage,
  [AiKeys.KnowledgeBase]: KnowledgeBase,
  [AiKeys.SkillManager]: SkillManagerPage,
  [AiKeys.McpManager]: McpManagerPage,
  [AiKeys.LocalModel]: LocalModelPage,
};
