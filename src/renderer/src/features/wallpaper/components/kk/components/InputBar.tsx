import React from 'react';
import { useState, useCallback, useRef, useEffect } from 'react';
import { InputBarContainer, MessageInput, SendButton } from './InputBarStyles';

/** 输入条组件属性 */
export interface InputBarProps {
  /** 是否显示 */
  show: boolean;
  /** 发送消息回调 */
  onSend: (message: string) => void;
  /** 鼠标进入回调 */
  onMouseEnter?: () => void;
  /** 鼠标离开回调 */
  onMouseLeave?: () => void;
}

/** 输入条组件 - 从精灵球直接发送消息到 OpenClaw */
export const InputBar: React.FC<InputBarProps> = ({
  show,
  onSend,
  onMouseEnter,
  onMouseLeave,
}) => {
  /** 输入文字状态 */
  const [inputValue, setInputValue] = useState('');
  /** 输入框引用 */
  const inputRef = useRef<HTMLInputElement>(null);

  /** 显示时自动聚焦输入框，隐藏时失焦 */
  useEffect(() => {
    if (show && inputRef.current) {
      inputRef.current.focus();
    } else if (!show && inputRef.current) {
      inputRef.current.blur();
    }
  }, [show]);

  /** 处理发送 */
  const handleSend = useCallback(() => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setInputValue('');
  }, [inputValue, onSend]);

  /** 处理键盘事件 */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  /** 处理输入变化 */
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setInputValue(e.target.value);
    },
    [],
  );

  return (
    <InputBarContainer $show={show} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      <MessageInput
        ref={inputRef}
        value={inputValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder="说点什么..."
        maxLength={200}
      />
      <SendButton onClick={handleSend}>发送</SendButton>
    </InputBarContainer>
  );
};
