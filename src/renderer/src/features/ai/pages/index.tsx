import { AiKeys } from '../consts/tabs';
import { OperatingFloor } from './OperatingFloor';
import { KnowledgeBase } from './KnowledgeBase';
import { AIMedia } from '../../../components/ai/AIMedia';
import { ImageMaxPage } from './ImageMax';
import { SkillManagerPage } from './SkillManager';
import { PromptManagerPage } from './PromptManager';
import { AgentManagerPage } from './AgentManager';
import { McpManagerPage } from './McpManager';
import { FeatureSettingsPage } from './FeatureSettings';
import { Channels } from './Channels';
import { Gateway } from './Gateway';
import { TraceSettingsPage } from './TraceSettings';
import { LocalModelPage } from './LocalModel';
import { FileProcessorPage } from './FileProcessor';

export const AiTabPages = {
  [AiKeys.OperatingFloor]: OperatingFloor,
  [AiKeys.Media]: AIMedia,
  [AiKeys.KnowledgeBase]: KnowledgeBase,
  [AiKeys.ImageMax]: ImageMaxPage,
  [AiKeys.SkillManager]: SkillManagerPage,
  [AiKeys.PromptManager]: PromptManagerPage,
  [AiKeys.AgentManager]: AgentManagerPage,
  [AiKeys.McpManager]: McpManagerPage,
  [AiKeys.FeatureSettings]: FeatureSettingsPage,
  [AiKeys.Channels]: Channels,
  [AiKeys.Gateway]: Gateway,
  [AiKeys.TraceSettings]: TraceSettingsPage,
  [AiKeys.LocalModel]: LocalModelPage,
  [AiKeys.FileProcessor]: FileProcessorPage,
};
