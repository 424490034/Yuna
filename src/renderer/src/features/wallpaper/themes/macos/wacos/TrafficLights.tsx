/**
 * WacOS 交通灯（红绿灯）控件。
 *
 * 度量来自 `janelas/src/mj1.rs:895-911,1520-1575` 与 `comum/src/semaforo.rs`：
 * - Tahoe 标准：首灯圆心 16、间距 23、半径 7（直径 14pt）
 * - 工具窗口：14 / 20 / 6
 * - 未激活且未悬停：暗 白0.22 / 亮 黑0.18
 * - 外环：黑0.12、半径 r-0.25、线宽 0.5
 * - 悬停字形（墨色 rgba(0,0,0,.55)）：关闭 ×（半宽 2.6，线宽 1.2）、
 *   最小化 —（±3.2，线宽 1.3）、缩放 = 两个对角三角（s=3.6，o=0.6）
 * - 字形仅在悬停到整组时显示，组内任一按钮悬停即整组点亮
 * - 无动画：hover / press 是瞬时状态切换
 */
import React, { useState } from 'react';
import styled from 'styled-components';

export type TrafficLightsVariant = 'std' | 'utility';

type TrafficLightsProps = {
  onClose?: () => void;
  onMinimize?: () => void;
  onZoom?: () => void;
  /** 是否激活；非激活且未悬停时填充为 --wacos-tl-inactive */
  active?: boolean;
  variant?: TrafficLightsVariant;
  /** 是否提供缩放按钮 */
  zoomable?: boolean;
  /** 是否提供最小化按钮 */
  minimizable?: boolean;
  className?: string;
};

const METRICS: Record<
  TrafficLightsVariant,
  { first: number; pitch: number; r: number }
> = {
  std: { first: 16, pitch: 23, r: 7 },
  utility: { first: 14, pitch: 20, r: 6 },
};

const Group = styled.div<{ $pitch: number; $r: number }>`
  display: inline-flex;
  align-items: center;
  gap: ${({ $pitch, $r }) => $pitch - $r * 2}px;
  /* 命中容差：|dx| ≤ 9、|dy| ≤ 8（mj1.rs:1599-1606） */
  padding: 4px 6px;
  margin: -4px -6px;
`;

const Light = styled.button<{ $color: string; $glyph: string; $r: number; $showGlyph: boolean }>`
  position: relative;
  width: ${({ $r }) => $r * 2}px;
  height: ${({ $r }) => $r * 2}px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: ${({ $color }) => $color};
  /* 外环：黑0.12、半径 r-0.25、线宽 0.5 */
  box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  outline: none;
  -webkit-app-region: no-drag;

  /* 命中区扩展：圆点直径很小，用透明伪元素把可点击区域
     水平向两侧各扩 4px（填补灯间距，std 9px / utility 8px 相邻不重叠），
     垂直上下各扩 9px，避免必须精确瞄准圆点才能关闭/最小化/最大化 */
  &::before {
    content: '';
    position: absolute;
    inset: -9px -4px;
  }

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: ${({ $glyph }) => $glyph};
    background-repeat: no-repeat;
    background-position: center;
    background-size: ${({ $r }) => $r * 2}px ${({ $r }) => $r * 2}px;
    opacity: ${({ $showGlyph }) => ($showGlyph ? 1 : 0)};
  }
`;

const buildGlyph = (kind: 'close' | 'minimize' | 'zoom', r: number) => {
  const size = r * 2;
  const c = size / 2;
  const ink = 'rgba(0,0,0,0.55)';

  if (kind === 'close') {
    const h = 2.6;
    return `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="M${c - h} ${c - h}L${c + h} ${c + h}M${c + h} ${c - h}L${c - h} ${c + h}" stroke="${ink}" stroke-width="1.2" stroke-linecap="round"/></svg>`,
    )}")`;
  }

  if (kind === 'minimize') {
    const h = 3.2;
    return `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="M${c - h} ${c}H${c + h}" stroke="${ink}" stroke-width="1.3" stroke-linecap="round"/></svg>`,
    )}")`;
  }

  // Tahoe 缩放：两个对角三角（s=3.6，o=0.6）
  const s = 3.6;
  const o = 0.6;
  return `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><path d="M${c - o} ${c - o}L${c - o - s} ${c - o}L${c - o} ${c - o - s}Z M${c + o} ${c + o}L${c + o + s} ${c + o}L${c + o} ${c + o + s}Z" fill="${ink}"/></svg>`,
  )}")`;
};

export const TrafficLights: React.FC<TrafficLightsProps> = ({
  onClose,
  onMinimize,
  onZoom,
  active = true,
  variant = 'std',
  zoomable = true,
  minimizable = true,
  className,
}) => {
  const [hovered, setHovered] = useState(false);
  const { pitch, r } = METRICS[variant];
  const lit = active || hovered;
  const fill = (color: string) => (lit ? color : 'var(--wacos-tl-inactive)');

  return (
    <Group
      className={className}
      data-traffic-light-group
      $pitch={pitch}
      $r={r}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <Light
        type="button"
        aria-label="关闭"
        title="关闭"
        $r={r}
        $color={fill('var(--wacos-tl-red)')}
        $glyph={buildGlyph('close', r)}
        $showGlyph={hovered}
        onClick={(e) => {
          e.stopPropagation();
          onClose?.();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        data-traffic-light="close"
      />
      {minimizable ? (
        <Light
          type="button"
          aria-label="最小化"
          title="最小化"
          $r={r}
          $color={fill('var(--wacos-tl-yellow)')}
          $glyph={buildGlyph('minimize', r)}
          $showGlyph={hovered}
          onClick={(e) => {
            e.stopPropagation();
            onMinimize?.();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          data-traffic-light="minimize"
        />
      ) : null}
      {zoomable ? (
        <Light
          type="button"
          aria-label="缩放"
          title="缩放"
          $r={r}
          $color={fill('var(--wacos-tl-green)')}
          $glyph={buildGlyph('zoom', r)}
          $showGlyph={hovered}
          onClick={(e) => {
            e.stopPropagation();
            onZoom?.();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          data-traffic-light="zoom"
        />
      ) : null}
    </Group>
  );
};
