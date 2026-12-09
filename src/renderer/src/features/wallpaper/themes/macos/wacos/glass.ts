/**
 * WacOS 玻璃 / 面板基础样式（styled-components）。
 *
 * - 需要 `backdrop-filter` 的表面（菜单栏、Dock、弹出面板）用 `GlassSurface`。
 * - 菜单与内部窗口**刻意禁用** `backdrop-filter`：新建元素会采样壁纸视频做模糊，
 *   低配 GPU 会整窗假死 1-3s（见 MacContextMenu/styles.ts 注释）。这类表面用
 *   `SolidSurface`（Tahoe 玻璃着色 + 无模糊）。
 * - 细线约定：外侧暗边（separação）+ 内侧亮高光（specular），见 material.md §5。
 */
import styled, { css } from 'styled-components';

/** 玻璃模糊：σ=16 DIP → blur 32px，饱和 1.65（backdrop.rs:104-106） */
export const glassBackdrop = css`
  backdrop-filter: blur(var(--wacos-glass-blur))
    saturate(var(--wacos-glass-saturate));
  -webkit-backdrop-filter: blur(var(--wacos-glass-blur))
    saturate(var(--wacos-glass-saturate));
`;

/** 外侧暗边 + 内侧亮高光（vidro.rs:32-122） */
export const glassRim = css`
  border: 1px solid var(--wacos-rim-outer);
  box-shadow:
    inset 0 0 0 1px var(--wacos-rim-ambient),
    inset 0 1px 0 rgba(255, 255, 255, var(--wacos-spec-hi));
`;

type SurfaceProps = {
  /** 圆角，默认面板 26pt */
  $radius?: number;
  /** 阴影，默认弹出面板阴影 */
  $shadow?: string;
};

/**
 * 带模糊的玻璃表面：弹出面板 / 控制中心 / Dock 底板 / 菜单栏。
 * 性能提示：每块玻璃面板只用一个 `backdrop-filter` 容器，子元素只叠半透明填充。
 */
export const GlassSurface = styled.div<SurfaceProps>`
  position: relative;
  box-sizing: border-box;
  border-radius: ${({ $radius = 26 }) => $radius}px;
  background: var(--wacos-popup-glass);
  ${glassBackdrop}
  ${glassRim}
  box-shadow:
    ${({ $shadow }) => $shadow ?? 'var(--wacos-shadow-popup)'},
    inset 0 0 0 1px var(--wacos-rim-ambient);
`;

/** 不带模糊的玻璃着色表面：右键菜单 / 内部窗口 / 组件面板 */
export const SolidSurface = styled.div<SurfaceProps>`
  position: relative;
  box-sizing: border-box;
  border-radius: ${({ $radius = 12 }) => $radius}px;
  background: var(--wacos-menu-glass);
  border: 1px solid var(--wacos-rim-outer);
  box-shadow:
    ${({ $shadow }) => $shadow ?? 'var(--wacos-shadow-menu)'},
    inset 0 0 0 1px var(--wacos-rim-ambient);
`;

/** 面板内部分组卡片（tahoe 分组：仅色调填充、无描边，radius 11） */
export const PanelGroup = styled.div`
  border-radius: 11px;
  background: var(--theme-component-bg);
`;

/** 面板标题：13pt semibold */
export const PanelTitle = styled.div`
  font-size: 13px;
  font-weight: 600;
  color: var(--wacos-text-primary);
`;

/** 面板次要文本：11pt */
export const PanelCaption = styled.div`
  font-size: 11px;
  color: var(--wacos-text-secondary);
`;

/** 分隔线：1px，左右各内缩 10（main.rs:2385-2427） */
export const PanelSeparator = styled.div`
  height: 1px;
  margin: 0 10px;
  background: var(--wacos-separator);
`;

/** Tooltip（WacOS dica.rs:126-138；Dock 标签用 26 高 + 圆角 6） */
export const TooltipBubble = styled.div`
  box-sizing: border-box;
  height: 26px;
  padding: 0 11px;
  display: inline-flex;
  align-items: center;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1;
  white-space: nowrap;
  color: var(--wacos-tooltip-fg);
  background: var(--wacos-tooltip-bg);
  border: 0.8px solid var(--wacos-rim-outer);
  box-shadow: var(--wacos-shadow-tooltip);
  pointer-events: none;
`;
