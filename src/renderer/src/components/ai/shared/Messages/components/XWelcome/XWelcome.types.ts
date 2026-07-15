// info XWelcome 类型定义 — 空状态欢迎页组件 Props
import type { ReactNode } from 'react';
// info GetProp 类型工具 — 提取 Prompts onItemClick 的参数类型
import type { GetProp } from 'antd';
// info Prompts 组件类型
import type { Prompts } from '@ant-design/x';
// info Prompt 组配置类型（复用 AiChatPanel 定义）
import type { PromptGroupConfig } from '../../../AiChatPanel/types';

// info onItemClick 回调参数类型
export type PromptItemClickInfo = GetProp<typeof Prompts, 'onItemClick'> extends (
  info: infer I,
) => void
  ? I
  : never;

// info XWelcome 组件 Props
export interface XWelcomeProps {
  // info 欢迎标题
  title: string;
  // info 欢迎描述
  description: string;
  // info Prompt 组列表（可点击的建议卡片）
  promptGroups: PromptGroupConfig[];
  // info 点击 prompt 项时的回调（传入提取的文本）
  onPromptClick: (text: string) => void;
  // info 自定义图标（不传则不渲染图标）
  icon?: ReactNode;
  // info 自定义文本提取函数（不传则默认从 info.data.description 提取）
  extractPromptText?: (info: PromptItemClickInfo) => string | undefined;
}
