// info Prompt — 系统提示消息展示组件
import React from 'react';
import type { YuanUIMessage } from '../types/message';
import { PromptContainer, PromptText } from './shared';

/**
 * Prompt Props
 */
interface PromptProps {
  // info 消息数据
  message: YuanUIMessage;
}

/**
 * Prompt — 系统提示消息展示
 * 仅当 message.role 为 'system' 时渲染
 * 显示系统提示的文本内容
 */
export const Prompt: React.FC<PromptProps> = ({ message }) => {
  // info 非 system 角色不渲染
  if (message.role !== 'system') {
    return null;
  }

  // info 无内容时返回 null
  if (!message.content) {
    return null;
  }

  return (
    <PromptContainer>
      <PromptText>{message.content}</PromptText>
    </PromptContainer>
  );
};
