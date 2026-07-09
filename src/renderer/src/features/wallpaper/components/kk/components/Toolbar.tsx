import React from 'react';
import { useCallback } from 'react';
import type { ToolbarButtonType } from '../types/types';
import { ToolbarContainer, ToolButton } from './ToolbarStyles';

/** 工具栏组件属性 */
export interface ToolbarProps {
  /** 是否可见 */
  visible: boolean;
  /** 语音是否开启 */
  voiceOn: boolean;
  /** 按钮点击回调 */
  onButtonClick: (type: ToolbarButtonType) => void;
  /** 鼠标进入回调 */
  onMouseEnter?: () => void;
  /** 鼠标离开回调 */
  onMouseLeave?: () => void;
}

/** 工具栏组件 - hover 精灵球时显示 */
export const Toolbar: React.FC<ToolbarProps> = ({
  visible,
  voiceOn,
  onButtonClick,
  onMouseEnter,
  onMouseLeave,
}) => {
  /** 处理发消息按钮点击 */
  const handleChatClick = useCallback(() => {
    onButtonClick('chat');
  }, [onButtonClick]);

  /** 处理语音按钮点击 */
  const handleVoiceClick = useCallback(() => {
    onButtonClick('voice');
  }, [onButtonClick]);

  return (
    <ToolbarContainer $visible={visible} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      {/* 发消息按钮 */}
      <ToolButton onClick={handleChatClick} title="发消息">
        💬
      </ToolButton>

      {/* 语音开关按钮 */}
      <ToolButton onClick={handleVoiceClick} $active={voiceOn} title={voiceOn ? '关闭语音' : '开启语音'}>
        {voiceOn ? '🎤' : '🔇'}
      </ToolButton>
    </ToolbarContainer>
  );
};
