import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FontSize } from '../../../styles/FontSize';

/** 输入条容器 */
const InputBarContainer = styled.div<{ $show: boolean }>`
  position: absolute;
  bottom: calc(50% + 76px);
  left: 50%;
  display: flex;
  gap: 4px;
  opacity: ${({ $show }) => ($show ? 1 : 0)};
  pointer-events: ${({ $show }) => ($show ? 'auto' : 'none')};
  transform: translateX(-50%);
  transition: all 0.25s cubic-bezier(0.25, 0.46, 0.45, 0.94);
  z-index: 21;
  -webkit-app-region: no-drag;
`;

/** 消息输入框 */
const MessageInput = styled.input`
  width: 160px;
  padding: 4px 10px;
  border: none;
  border-radius: 12px;
  background: ${Color.KKToolbarBackground};
  color: ${Color.TextPrimary};
  font-size: ${FontSize.XSmall};
  outline: none;
  box-shadow: 0 2px 8px ${Color.EdgeShadow};

  &::placeholder {
    color: ${Color.TextDesc};
  }

  &:focus {
    box-shadow: 0 2px 12px ${Color.EdgeShadow};
  }
`;

/** 发送按钮 */
const SendButton = styled.button`
  min-width: 26px;
  padding: 4px 8px;
  border: none;
  border-radius: 12px;
  background: ${Color.KKToolbarBackground};
  color: ${Color.TextPrimary};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  box-shadow: 0 2px 8px ${Color.EdgeShadow};
  transition: all 0.15s ease;

  &:hover {
    background: ${Color.KKToolbarActive};
    box-shadow: 0 2px 12px ${Color.EdgeShadow};
  }

  &:active {
    transform: scale(0.95);
  }
`;

/** 输入条组件属性 */
interface KKDesktopInputBarProps {
  /** 是否显示 */
  show: boolean;
  /** 发送消息回调 */
  onSend: (message: string) => void;
  /** 鼠标进入回调 */
  onMouseEnter?: () => void;
}

/** KK 桌面输入条 */
export const KKDesktopInputBar: React.FC<KKDesktopInputBarProps> = ({
  show,
  onSend,
  onMouseEnter,
}) => {
  /** 输入文字 */
  const [inputValue, setInputValue] = useState('');
  /** 输入框引用 */
  const inputRef = useRef<HTMLInputElement>(null);

  /** 根据显示状态处理焦点 */
  useEffect(() => {
    if (show) {
      inputRef.current?.focus();
      return;
    }
    inputRef.current?.blur();
  }, [show]);

  /** 处理发送 */
  const handleSend = useCallback(() => {
    const trimmed = inputValue.trim();
    if (!trimmed) {
      return;
    }
    onSend(trimmed);
    setInputValue('');
  }, [inputValue, onSend]);

  /** 处理键盘事件 */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== 'Enter') {
        return;
      }
      event.preventDefault();
      handleSend();
    },
    [handleSend],
  );

  /** 处理输入变化 */
  const handleChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setInputValue(event.target.value);
  }, []);

  return (
    <InputBarContainer $show={show} onMouseEnter={onMouseEnter}>
      <MessageInput
        ref={inputRef}
        value={inputValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder="说点什么..."
        maxLength={200}
      />
      <SendButton onClick={handleSend}>↑</SendButton>
    </InputBarContainer>
  );
};
