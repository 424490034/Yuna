/**
 * 可拖拽面板分隔条
 * 通过鼠标拖拽调整左右面板的宽度比例
 */
import { useCallback, useRef, useState, useEffect } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';

/* 分隔条容器 */
const DividerHandle = styled.div<{ $dragging: boolean }>`
  width: 6px;
  min-width: 6px;
  height: 100%;
  cursor: col-resize;
  background: ${({ $dragging }) =>
    $dragging ? Color.PrimaryAlpha : Color.Transparent};
  position: relative;
  flex-shrink: 0;
  user-select: none;
  z-index: 10;
  transition: background 0.15s ease;

  /* 居中高亮线 */
  &::after {
    content: '';
    position: absolute;
    top: 0;
    left: 50%;
    transform: translateX(-50%);
    width: 2px;
    height: 100%;
    background: ${({ $dragging }) =>
      $dragging ? Color.Primary : Color.BorderPrimary};
    opacity: ${({ $dragging }) => ($dragging ? 1 : 0)};
    transition: opacity 0.15s ease;
  }

  &:hover::after {
    opacity: 1;
    background: ${Color.Primary};
  }
`;

/* PanelResizeDivider 属性 */
interface PanelResizeDividerProps {
  /* 容器父元素 ref */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /* 当前左侧宽度百分比 */
  leftPct: number;
  /* 宽度百分比变更回调 */
  onResize: (leftPct: number) => void;
  /* 最小左侧宽度百分比 */
  minLeftPct?: number;
  /* 最大左侧宽度百分比 */
  maxLeftPct?: number;
}

/* 可拖拽面板分隔条组件 */
export function PanelResizeDivider({
  containerRef,
  leftPct,
  onResize,
  minLeftPct = 20,
  maxLeftPct = 70,
}: PanelResizeDividerProps) {
  /* 拖拽状态 */
  const [dragging, setDragging] = useState(false);
  /* 拖拽起始位置 */
  const startXRef = useRef<number>(0);
  /* 拖拽起始百分比 */
  const startPctRef = useRef<number>(0);

  /* 鼠标移动处理 */
  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!containerRef.current) return;
      const containerRect = containerRef.current.getBoundingClientRect();
      const deltaX = e.clientX - startXRef.current;
      const deltaPct = (deltaX / containerRect.width) * 100;
      const newPct = Math.min(
        maxLeftPct,
        Math.max(minLeftPct, startPctRef.current + deltaPct),
      );
      onResize(newPct);
    },
    [containerRef, onResize, minLeftPct, maxLeftPct],
  );

  /* 鼠标释放处理 */
  const handleMouseUp = useCallback(() => {
    setDragging(false);
  }, []);

  /* 全局事件绑定/清理 */
  useEffect(() => {
    if (!dragging) return;
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, handleMouseMove, handleMouseUp]);

  /* 拖拽开始 */
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      startXRef.current = e.clientX;
      startPctRef.current = leftPct;
      setDragging(true);
    },
    [leftPct],
  );

  return <DividerHandle $dragging={dragging} onMouseDown={handleMouseDown} />;
}
