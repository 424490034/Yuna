import type { ReactNode } from 'react';

import type { ComposerInputTokenKind } from './types';

// info 聊天输入 Token 种类（与 ComposerInputTokenKind 保持一致）
export type ChatInputTokenKind = ComposerInputTokenKind;

// info 聊天 Token 视图接口
export interface ChatTokenView {
  // info 唯一标识
  id: string;
  // info Token 种类
  kind: ChatInputTokenKind;
  // info 显示标签
  label: string;
  // info 图标（可选）
  icon?: ReactNode;
  // info 描述（可选）
  description?: string;
  // info 提示文本（可选）
  promptText?: string;
  // info 附加数据
  payload?: unknown;
}