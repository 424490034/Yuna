import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontWeight } from '../../../../styles/FontWeight';

/** 气泡显示时长（毫秒） */
const BUBBLE_DURATION_MS = 3200;
/** 可点击气泡显示时长（毫秒；多行内容阅读时间更长） */
const CLICKABLE_BUBBLE_DURATION_MS = 8000;

/** 气泡与宠物间距（px） */
const BUBBLE_GAP_PX = 8;

/** 气泡字号缩放基准边长（ pet 设计稿基准 462px） */
const FONT_SCALE_BASE_SIZE = 462;
/** 气泡字号下限（px，小尺寸宠物时保证可读） */
const FONT_SIZE_MIN = 10;

/**
 * 气泡字号缩放：全局 font × 宠物边长 / 462，下限 10px。
 * petSize 为该实例显示边长（stage 边长而非裁切边长），font 为全局界面字号。
 */
export const bubbleFontSize = (font: number, petSize: number): number => {
  return Math.max(FONT_SIZE_MIN, Math.round((font * petSize) / FONT_SCALE_BASE_SIZE));
};

/** 队列元素（文案 + 是否可点击 + 跳转线程 id） */
export type PetBubbleItem = {
  /** 展示文案 */
  message: string;
  /** 点击跳转 ide 会话线程 id（空串不可点） */
  threadId: string;
};

/** 气泡方位 */
export type PetBubblePlacement = 'top' | 'bottom' | 'left' | 'right';

/** 气泡容器（位置经 JS 测量换算后夹取到窗口内） */
const BubbleShell = styled.div<{
  $visible: boolean;
  $clickable: boolean;
  $fontSize: number;
}>`
  position: absolute;
  max-width: 240px;
  padding: 8px 12px;
  border-radius: 12px;
  background: ${Color.BackgroundPrimary};
  color: ${Color.TextColor};
  font-size: ${({ $fontSize }) => $fontSize}px;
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

/** 气泡组件入参（message 改为 FIFO 队列消费语义） */
type PetBubbleProps = {
  /** 展示文案（空串隐藏）；连续写入按 FIFO 逐条展示，后写不覆盖 */
  message: string;
  /** 打字机覆盖文案（非空时优先展示且不入队；workOutput 后写覆盖语义保留） */
  override?: string;
  /** 气泡相对宠物的方位（父级按窗口空间自动选位） */
  placement: PetBubblePlacement;
  /** 宠物边长（气泡定位与字号缩放基准） */
  petSize: number;
  /** 全局界面字号（font 字段，字号随 petSize 缩放） */
  font: number;
  /** 点击回调（提供后气泡可点击；用于跳转 ide 会话） */
  onClick?: (item: PetBubbleItem) => void;
};

/** 消息弹框（上下左右四方位；FIFO 队列逐条展示，坐标夹取窗口内不遮宠物本体） */
export const PetBubble: React.FC<PetBubbleProps> = ({
  message,
  override,
  placement,
  petSize,
  font,
  onClick,
}) => {
  /** FIFO 队列（head 为当前展示项；写侧后写追加不覆盖） */
  const [queue, setQueue] = useState<PetBubbleItem[]>([]);
  /** 队列写入去重引用（同文案且上一条未消费时不再追加） */
  const lastEnqueuedRef = useRef('');
  /** 当前展示项（队首消费中） */
  const head = queue[0] ?? null;
  /** 可见状态 */
  const [visible, setVisible] = useState(false);
  /** 气泡实测尺寸（定位换算） */
  const shellRef = useRef<HTMLDivElement>(null);
  const [bubbleSize, setBubbleSize] = useState({ width: 0, height: 0 });

  /** 展示文案（override 优先，否则队首） */
  const displayItem: PetBubbleItem | null = useMemo(() => {
    if (override) {
      return { message: override, threadId: '' };
    }
    return head;
  }, [override, head]);

  /** 展示文案内容 */
  const displayMessage = displayItem?.message ?? '';

  /** 新文案入队（同文案去重；override 展示期间照常排队） */
  useEffect(() => {
    if (!message) {
      return;
    }
    if (message === lastEnqueuedRef.current && queue.length > 0) {
      return;
    }
    lastEnqueuedRef.current = message;
    setQueue((prev) => [...prev, { message, threadId: '' }]);
    // info queue 长度仅作去重参照，message 变化才是入队信号
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message]);

  /** 展示项变化驱动可见态 */
  useEffect(() => {
    if (!displayMessage) {
      setVisible(false);
    } else {
      setVisible(true);
    }
  }, [displayMessage]);

  /** 展示项驻留计时（可点击 8s / 普通 3.2s）到点出队；override 只抢显示不打断队列老化节奏 */
  useEffect(() => {
    if (!displayItem) {
      return;
    }
    /** 驻留时长（可点击气泡阅读更久） */
    const duration = onClick ? CLICKABLE_BUBBLE_DURATION_MS : BUBBLE_DURATION_MS;
    const timer = setTimeout(() => {
      setQueue((prev) => prev.slice(1));
    }, duration);
    return () => clearTimeout(timer);
  }, [displayItem, onClick]);

  /** 文案/方位变化时测量气泡实际尺寸 */
  useLayoutEffect(() => {
    const el = shellRef.current;
    if (!el || !displayMessage) {
      return;
    }
    setBubbleSize({ width: el.offsetWidth, height: el.offsetHeight });
  }, [displayMessage, placement]);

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
  const hasContent = displayMessage.length > 0;
  /** 是否可点击（回调存在即整条气泡可点；跳转目标由父级路由判定，保留既有复制语义） */
  const clickable = !!onClick;
  /** 缩放后气泡字号 */
  const scaledFont = useMemo(() => bubbleFontSize(font, petSize), [font, petSize]);

  /** 点击处理（携带队列项供跳转；隐藏气泡避免连点） */
  const handleClick = useMemo(
    () =>
      clickable
        ? () => {
            if (displayItem) {
              onClick?.(displayItem);
            }
            setQueue((prev) => prev.slice(1));
          }
        : undefined,
    [clickable, displayItem, onClick],
  );

  if (!hasContent) {
    return null;
  }

  return (
    <BubbleShell
      ref={shellRef}
      $visible={visible}
      $clickable={clickable}
      $fontSize={scaledFont}
      style={position}
      onClick={handleClick}
      data-pet-hit
    >
      {displayMessage}
    </BubbleShell>
  );
};
