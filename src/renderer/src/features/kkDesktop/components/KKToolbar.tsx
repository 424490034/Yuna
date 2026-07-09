import React, { useCallback } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontWeight } from '../../../styles/FontWeight';
import type { KKToolbarButtonType, ModelInfo } from '../types';

/** 工具栏容器 */
const ToolbarContainer = styled.div<{ $visible: boolean }>`
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
  opacity: ${({ $visible }) => ($visible ? 1 : 0)};
  pointer-events: ${({ $visible }) => ($visible ? 'auto' : 'none')};
  position: relative;
  z-index: 3;
  transition: opacity 0.25s ease;
  -webkit-app-region: no-drag;
`;

/** 工具图标按钮 */
const ToolButton = styled.button<{ $active?: boolean }>`
  width: 26px;
  height: 26px;
  border: none;
  padding: 0;
  border-radius: 50%;
  background: ${({ $active }) =>
    $active ? Color.KKToolbarActive : Color.KKToolbarBackground};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
  box-shadow: ${({ $active }) =>
    $active
      ? '0 0 8px rgba(255,255,255,0.5), 0 2px 8px rgba(0,0,0,0.15)'
      : '0 2px 8px rgba(0,0,0,0.15)'};

  &:hover:not(:disabled) {
    transform: scale(1.2);
    box-shadow: 0 3px 12px rgba(0,0,0,0.2);
  }

  &:active:not(:disabled) {
    transform: scale(0.9);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }
`;

/** 工具按钮内 SVG 图标 */
const ToolIcon = styled.svg`
  width: 13px;
  height: 13px;
  stroke: ${Color.KKModelIcon};
  stroke-width: 2;
  fill: none;
  stroke-linecap: round;
  stroke-linejoin: round;
`;

/** 模型切换按钮（圆角胶囊形） */
const ModelButton = styled.button`
  height: 26px;
  min-width: 26px;
  padding: 0 6px;
  border: none;
  border-radius: 13px;
  background: ${Color.KKToolbarBackground};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
  box-shadow: 0 2px 8px rgba(0,0,0,0.15);

  &:hover {
    transform: scale(1.2);
    background: ${Color.KKToolbarBackground};
    box-shadow: 0 3px 12px rgba(0,0,0,0.2);
  }

  &:active {
    transform: scale(0.9);
  }
`;

/** 模型名称文字 */
const ModelLabel = styled.span<{ $color: string }>`
  font-size: 9px;
  font-weight: ${FontWeight.Bold};
  color: ${({ $color }) => $color};
  line-height: 1;
  white-space: nowrap;
`;

/** 工具栏组件属性 */
interface KKToolbarProps {
  /** 是否可见 */
  visible: boolean;
  /** 语音是否开启 */
  voiceOn: boolean;
  /** 语音输入是否录音中 */
  voiceInputRecording: boolean;
  /** 语音输入是否禁用 */
  voiceInputDisabled: boolean;
  /** 语音输入状态文字 */
  voiceInputStatusText: string;
  /** 当前模型信息 */
  currentModel: ModelInfo | null;
  /** 按钮点击回调 */
  onButtonClick: (type: KKToolbarButtonType) => void;
}

/** KK 增强版工具栏 */
export const KKToolbar: React.FC<KKToolbarProps> = ({
  visible,
  voiceOn,
  voiceInputRecording,
  voiceInputDisabled,
  voiceInputStatusText,
  currentModel,
  onButtonClick,
}) => {
  /** 聊天按钮点击 */
  const handleChatClick = useCallback(() => {
    onButtonClick('chat');
  }, [onButtonClick]);

  /** 语音输入按钮点击 */
  const handleVoiceInputClick = useCallback(() => {
    onButtonClick('voiceInput');
  }, [onButtonClick]);

  /** 语音按钮点击 */
  const handleVoiceClick = useCallback(() => {
    onButtonClick('voice');
  }, [onButtonClick]);

  /** 截图按钮点击 */
  const handleScreenshotClick = useCallback(() => {
    onButtonClick('screenshot');
  }, [onButtonClick]);

  /** 模型切换按钮点击 */
  const handleModelClick = useCallback(() => {
    onButtonClick('model');
  }, [onButtonClick]);

  /** 模型显示名称 */
  const modelLabel = currentModel?.icon || currentModel?.shortName || 'OP';
  /** 模型颜色（使用 Color 常量作为默认值） */
  const modelColor = currentModel?.color || Color.KKModelIcon;

  return (
    <ToolbarContainer $visible={visible}>
      {/* 聊天按钮 */}
      <ToolButton type="button" onClick={handleChatClick} title="发消息">
        <ToolIcon viewBox="0 0 24 24">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </ToolIcon>
      </ToolButton>

      {/* 语音输入按钮 */}
      <ToolButton
        type="button"
        onClick={handleVoiceInputClick}
        $active={voiceInputRecording}
        disabled={voiceInputDisabled}
        title={voiceInputStatusText}
        aria-pressed={voiceInputRecording}
      >
        <ToolIcon viewBox="0 0 24 24">
          <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="23" />
          <line x1="8" y1="23" x2="16" y2="23" />
        </ToolIcon>
      </ToolButton>

      {/* 语音开关按钮 */}
      <ToolButton
        type="button"
        onClick={handleVoiceClick}
        $active={voiceOn}
        title={voiceOn ? '关闭语音' : '开启语音'}
        aria-pressed={voiceOn}
      >
        {voiceOn ? (
          <ToolIcon viewBox="0 0 24 24">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15 9a4 4 0 0 1 0 6" />
            <path d="M17.7 6.3a8 8 0 0 1 0 11.4" />
          </ToolIcon>
        ) : (
          <ToolIcon viewBox="0 0 24 24">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="22" y1="9" x2="16" y2="15" />
            <line x1="16" y1="9" x2="22" y2="15" />
          </ToolIcon>
        )}
      </ToolButton>

      {/* 截图按钮 */}
      <ToolButton type="button" onClick={handleScreenshotClick} title="截图">
        <ToolIcon viewBox="0 0 24 24">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
          <circle cx="12" cy="13" r="4" />
        </ToolIcon>
      </ToolButton>

      {/* 模型切换按钮（胶囊形） */}
      <ModelButton type="button" onClick={handleModelClick} title="切换模型">
        <ModelLabel $color={modelColor}>{modelLabel}</ModelLabel>
      </ModelButton>
    </ToolbarContainer>
  );
};
