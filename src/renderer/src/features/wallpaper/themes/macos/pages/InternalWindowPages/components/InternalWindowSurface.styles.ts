import styled, { css } from 'styled-components';

export type InternalWindowSurfaceVariant = 'launchpad' | 'files' | 'wallpaper' | 'canvas' | 'ai';

// info 各变体背景浮光样式（预计算查找表，避免每次渲染调用 css 函数创建新样式）
const variantGlowStyles: Record<InternalWindowSurfaceVariant, ReturnType<typeof css>> = {
  files: css`
    background:
      radial-gradient(circle at 18% 78%, var(--theme-window-glow-primary), transparent 34%),
      radial-gradient(circle at 84% 12%, var(--theme-window-glow-secondary), transparent 32%);
  `,
  wallpaper: css`
    background:
      radial-gradient(circle at 74% 14%, var(--theme-window-glow-primary), transparent 36%),
      radial-gradient(circle at 24% 22%, var(--theme-window-glow-secondary), transparent 30%);
  `,
  canvas: css`
    background:
      radial-gradient(circle at 50% 8%, var(--theme-window-glow-secondary), transparent 34%),
      radial-gradient(circle at 12% 72%, var(--theme-window-glow-primary), transparent 28%);
  `,
  launchpad: css`
    background:
      radial-gradient(circle at 50% 0%, var(--theme-window-glow-secondary), transparent 36%),
      radial-gradient(circle at 18% 76%, var(--theme-window-glow-primary), transparent 32%);
  `,
  ai: css`
    background:
      radial-gradient(circle at 50% 0%, var(--theme-window-glow-secondary), transparent 36%),
      radial-gradient(circle at 18% 76%, var(--theme-window-glow-primary), transparent 32%);
  `,
};

// info 内部窗口根容器（Tahoe：窗口底色 + rim 描边 + Tahoe 阴影；禁 backdrop-filter 采样壁纸）
export const SurfaceRoot = styled.div<{
  $variant: InternalWindowSurfaceVariant;
  $motionReady: boolean;
}>`
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 560px;
  overflow: hidden;
  color: var(--wacos-text-primary);
  background: var(--wacos-window-bg);
  border: 1px solid var(--wacos-window-rim);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, var(--wacos-spec-hi)),
    ${({ $motionReady }) =>
      $motionReady
        ? 'var(--wacos-shadow-window)'
        : 'var(--wacos-shadow-window-inactive)'};
  backdrop-filter: none;
  -webkit-backdrop-filter: none;

  &::after {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background-image:
      linear-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
    background-size: 18px 18px;
    content: '';
    opacity: ${({ $motionReady }) =>
      $motionReady ? 'var(--theme-window-noise-opacity)' : 0};
  }
`;

// info 内部窗口背景浮光
export const SurfaceGlow = styled.div<{ $variant: InternalWindowSurfaceVariant }>`
  position: absolute;
  inset: -12%;
  z-index: 0;
  pointer-events: none;
  opacity: 0.42;
  transform: translate3d(0, 0, 0);
  ${({ $variant }) => variantGlowStyles[$variant]}
`;

// info 内部窗口内容层
export const SurfaceContent = styled.div<{ $safeAreaBottom: number }>`
  position: relative;
  z-index: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding-bottom: ${({ $safeAreaBottom }) => `${Math.max(16, $safeAreaBottom)}px`};
`;

// info 内部窗口页头层
export const SurfaceHeader = styled.div`
  flex-shrink: 0;
`;

// info 内部窗口主体层
export const SurfaceBody = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// info 内部窗口页脚层
export const SurfaceFooter = styled.div`
  flex-shrink: 0;
`;
