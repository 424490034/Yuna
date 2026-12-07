/**
 * quickChat.styles — 桌宠快速输入弹框外观（自适应宽度 + 图标工具行 + 录音脉冲）。
 */
import styled, { keyframes } from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { Radius } from '../../../../styles/Radius';

/** 输入框最小宽度 */
export const QUICK_CHAT_MIN_WIDTH = 160;
/** 输入框最大宽度 */
export const QUICK_CHAT_MAX_WIDTH = 340;
/** 输入框水平内边距补偿 */
export const QUICK_CHAT_H_PAD = 22;
/** 输入框最小高度 */
export const QUICK_CHAT_MIN_HEIGHT = 22;
/** 输入框最大高度 */
export const QUICK_CHAT_MAX_HEIGHT = 140;

/** 录音监听呼吸动画 */
const hearPulse = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
`;

/** 弹框外壳（固定定位，宽高由输入内容驱动） */
export const QuickChatShell = styled.div<{ $left: number; $top: number; $width: number }>`
  position: fixed;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}px;
  width: ${({ $width }) => $width}px;
  max-width: 80vw;
  box-sizing: border-box;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Large};
  background: ${Color.BackgroundPrimary};
  box-shadow: 0 10px 32px ${Color.CardHoverShadow};
  color: ${Color.TextPrimary};
  font-family: ${FontFamily.system};
  font-size: ${FontSize.Medium};
  line-height: 1.5;
  user-select: none;
  z-index: 130;
  pointer-events: auto;
  -webkit-app-region: no-drag;
`;

/** 自适应输入框 */
export const QuickChatInput = styled.textarea<{ $height: number }>`
  display: block;
  width: 100%;
  height: ${({ $height }) => $height}px;
  box-sizing: border-box;
  border: none;
  outline: none;
  padding: 8px 11px 9px;
  background: transparent;
  color: ${Color.TextPrimary};
  font-family: inherit;
  font-size: ${FontSize.Medium};
  line-height: 1.45;
  resize: none;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;

  &::placeholder {
    color: ${Color.TextDesc};
  }

  &:disabled {
    opacity: 0.55;
  }
`;

/** 工具行 */
export const QuickChatActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px 7px;
`;

/** 图标按钮 */
export const QuickChatIconButton = styled.button<{ $recording?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  border: none;
  border-radius: ${Radius.Small};
  background: transparent;
  color: ${({ $recording }) => ($recording ? Color.Error : Color.TextSecondary)};
  padding: 0;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease;

  &:hover:not(:disabled) {
    background: ${Color.BackgroundSecondary};
    color: ${Color.TextPrimary};
  }

  &:disabled {
    opacity: 0.45;
    cursor: default;
  }

  ${({ $recording }) =>
    $recording &&
    `
      background: ${Color.BackgroundRed};
      color: ${Color.Error};
      animation: ${hearPulse} 1s ease-in-out infinite;
    `}
`;

/** 图标 */
export const QuickChatIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
`;

/** 待发送图片 */
export const QuickChatAttach = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 2px;
`;

/** 缩略图 */
export const QuickChatThumb = styled.img`
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  object-fit: cover;
  border: 1px solid ${Color.BorderPrimary};
  border-radius: ${Radius.Small};
  background: ${Color.BackgroundSecondary};
`;

/** 移除图片 */
export const QuickChatAttachRemove = styled.button`
  padding: 2px 3px;
  border: none;
  border-radius: ${Radius.Small};
  background: transparent;
  color: ${Color.TextDesc};
  font-size: ${FontSize.Small};
  line-height: 1;
  cursor: pointer;

  &:hover {
    background: ${Color.BackgroundSecondary};
    color: ${Color.TextPrimary};
  }
`;

/** 提示行 */
export const QuickChatHint = styled.div`
  padding: 0 12px 8px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

/** 错误行 */
export const QuickChatError = styled.div`
  padding: 0 12px 8px;
  color: ${Color.Error};
  font-size: ${FontSize.Small};
  white-space: pre-wrap;
  overflow-wrap: anywhere;
`;

/** 隐藏文件选择器 */
export const QuickChatFileInput = styled.input`
  display: none;
`;
