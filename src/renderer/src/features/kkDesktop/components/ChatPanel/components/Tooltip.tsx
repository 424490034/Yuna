/**
 * Tooltip — 面板内按钮的自绘悬浮提示（挂 body、固定定位、跟随锚点上方）。
 *
 * 与平台原生 title 不同：不受父级 overflow 裁剪、样式跟随主题令牌、鼠标/键盘聚焦都可显示。
 */
import React, { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';

/** 悬浮提示气泡 */
const Tip = styled.div<{ $x: number; $y: number }>`
  position: fixed;
  left: ${({ $x }) => $x}px;
  top: ${({ $y }) => $y}px;
  transform: translate(-50%, -100%) translateY(-6px);
  z-index: 2147483000;
  max-width: 260px;
  padding: 6px 10px;
  border-radius: var(--void-radius-sm);
  background: var(--void-bg-3);
  color: var(--void-fg-0);
  font-size: ${FontSize.Small};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  box-shadow: var(--void-shadow-soft);
`;

/** 锚点处理器（展开到触发元素） */
export interface TooltipHandlers {
  onMouseEnter: (event: React.MouseEvent<HTMLElement>) => void;
  onMouseLeave: () => void;
  onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  onBlur: () => void;
}

/** hook 返回值 */
export interface TooltipController {
  /** 触发元素事件处理器 */
  handlers: TooltipHandlers;
  /** 气泡节点（挂 body；无锚点/空文案时为 null） */
  node: React.ReactPortal | null;
}

/** 自绘悬浮提示（返回事件处理器与挂 body 的气泡节点） */
export const useTooltip = (label: string): TooltipController => {
  /** 锚点中心 x / 顶部 y（null=不显示） */
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);

  /** 显示：按触发元素矩形取锚点 */
  const show = useCallback((element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    setAnchor({ x: rect.left + rect.width / 2, y: rect.top });
  }, []);

  /** 隐藏 */
  const hide = useCallback(() => setAnchor(null), []);

  /** 事件处理器（引用稳定） */
  const handlers = useMemo<TooltipHandlers>(
    () => ({
      onMouseEnter: (event) => show(event.currentTarget),
      onMouseLeave: hide,
      onFocus: (event) => show(event.currentTarget),
      onBlur: hide,
    }),
    [show, hide],
  );

  /** 文案（空白不显示） */
  const text = label.trim();
  /** 气泡节点 */
  const node =
    anchor && text && typeof document !== 'undefined'
      ? createPortal(
          <Tip $x={anchor.x} $y={anchor.y} role="tooltip">
            {text}
          </Tip>,
          document.body,
        )
      : null;

  return { handlers, node };
};
