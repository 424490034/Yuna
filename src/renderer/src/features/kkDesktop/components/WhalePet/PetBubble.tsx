import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

/** 气泡显示时长（毫秒） */
const BUBBLE_DURATION_MS = 3200;
/** 可点击气泡显示时长（毫秒；多行内容阅读时间更长） */
const CLICKABLE_BUBBLE_DURATION_MS = 8000;

/** 气泡与宠物间距（px） */
const BUBBLE_GAP_PX = 8;

/** 气泡方位 */
export type PetBubblePlacement = 'top' | 'bottom' | 'left' | 'right';

/** 气泡容器（位置经 JS 测量换算后夹取到窗口内） */
const BubbleShell = styled.div<{
  $visible: boolean;
  $clickable: boolean;
}>`
  position: absolute;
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
  /** 气泡相对宠物的方位（父级按窗口空间自动选位） */
  placement: PetBubblePlacement;
  /** 宠物边长（气泡定位基准） */
  petSize: number;
  /** 点击回调（提供后气泡可点击；用于跳转 ide 会话） */
  onClick?: () => void;
};

/** 消息弹框（上下左右四方位；坐标夹取窗口内不遮宠物本体） */
export const PetBubble: React.FC<PetBubbleProps> = ({
  message,
  placement,
  petSize,
  onClick,
}) => {
  /** 可见状态 */
  const [visible, setVisible] = useState(false);
  /** 气泡实测尺寸（定位换算） */
  const shellRef = useRef<HTMLDivElement>(null);
  const [bubbleSize, setBubbleSize] = useState({ width: 0, height: 0 });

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

  /** 文案/方位变化时测量气泡实际尺寸 */
  useLayoutEffect(() => {
    const el = shellRef.current;
    if (!el || !message) {
      return;
    }
    setBubbleSize({ width: el.offsetWidth, height: el.offsetHeight });
  }, [message, placement]);

  /**
   * 按方位计算气泡左上角（PetLayer 局部坐标；宠物占 (0,0)-(petSize,petSize)）。
   * 布局保证：四方位坐标均不与宠物矩形重叠（夹取只沿垂直于方位的轴向平移）。
   */
  const position = useMemo(() => {
    const gap = BUBBLE_GAP_PX;
    /** 理想坐标 */
    let left = 0;
    let top = 0;
    if (placement === 'top') {
      left = (petSize - bubbleSize.width) / 2;
      top = -gap - bubbleSize.height;
    } else if (placement === 'bottom') {
      left = (petSize - bubbleSize.width) / 2;
      top = petSize + gap;
    } else if (placement === 'left') {
      left = -gap - bubbleSize.width;
      top = (petSize - bubbleSize.height) / 2;
    } else {
      left = petSize + gap;
      top = (petSize - bubbleSize.height) / 2;
    }
    return { left, top };
  }, [placement, petSize, bubbleSize]);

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
    <BubbleShell
      ref={shellRef}
      $visible={visible}
      $clickable={clickable}
      style={position}
      onClick={handleClick}
      data-pet-hit
    >
      {message}
    </BubbleShell>
  );
};
