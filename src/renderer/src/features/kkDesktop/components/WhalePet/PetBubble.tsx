import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/** 气泡显示时长（毫秒） */
const BUBBLE_DURATION_MS = 3200;
/** 可点击气泡显示时长（毫秒；多行内容阅读时间更长） */
const CLICKABLE_BUBBLE_DURATION_MS = 8000;

/** 气泡容器 */
const BubbleShell = styled.div<{ $visible: boolean; $clickable: boolean }>`
  position: absolute;
  left: 50%;
  top: 6px;
  transform: translateX(-50%);
  max-width: 240px;
  padding: 8px 12px;
  border-radius: 12px;
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextColor};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  line-height: 18px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
  opacity: ${({ $visible }) => ($visible ? 1 : 0)};
  transition: opacity 0.25s ease;
  pointer-events: ${({ $clickable }) => ($clickable ? 'auto' : 'none')};
  cursor: ${({ $clickable }) => ($clickable ? 'pointer' : 'default')};
  white-space: pre-wrap;
  word-break: break-all;
  z-index: 20;
`;

/** 气泡组件入参 */
type PetBubbleProps = {
  /** 当前展示的文案（空串隐藏） */
  message: string;
  /** 点击回调（提供后气泡可点击；用于跳转 ide 会话） */
  onClick?: () => void;
};

/** 头顶气泡（文案变化自动展示并定时消退；可点击时延长驻留） */
export const PetBubble: React.FC<PetBubbleProps> = ({ message, onClick }) => {
  /** 可见状态 */
  const [visible, setVisible] = useState(false);

  /** 是否可点击（回调存在且有内容） */
  const clickable = useMemo(() => !!onClick && message.length > 0, [message, onClick]);

  /** 驻留时长（可点击气泡多行内容阅读更久） */
  const duration = useMemo(
    () => (clickable ? CLICKABLE_BUBBLE_DURATION_MS : BUBBLE_DURATION_MS),
    [clickable],
  );

  /** 文案变化时展示并定时隐藏 */
  useEffect(() => {
    if (!message) {
      setVisible(false);
      return;
    }
    setVisible(true);
    const timer = setTimeout(() => {
      setVisible(false);
    }, duration);
    return () => clearTimeout(timer);
  }, [message, duration]);

  /** 是否有内容需要渲染 */
  const hasContent = useMemo(() => message.length > 0, [message]);

  /** 点击处理（隐藏气泡避免连点） */
  const handleClick = useMemo(
    () => (clickable ? () => onClick?.() : undefined),
    [clickable, onClick],
  );

  if (!hasContent) {
    return null;
  }

  return (
    <BubbleShell $visible={visible} $clickable={clickable} onClick={handleClick} data-pet-hit>
      {message}
    </BubbleShell>
  );
};
