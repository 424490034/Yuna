// info 消息进入动画样式定义 — styled-components keyframes + 条件动画组件
// info 使用 styled-components 而非 CSS 文件，保持项目样式方案一致性
import styled, { keyframes, css } from 'styled-components';
import type { MessageEnterMotionVariant } from './messageEnterMotion';

// ──────────────────────────────────────────────
// Keyframes 定义
// ──────────────────────────────────────────────

// info 用户 inline 消息进入动画 — 从左上方向右下方滑入 + 淡入 + 缩放
const enterInlineKeyframes = keyframes`
  from {
    transform: translate3d(-6px, 14px, 0) scale(0.97);
    opacity: 0;
  }
  to {
    transform: translate3d(0, 0, 0) scale(1);
    opacity: 1;
  }
`;

// info 用户 bubble 消息进入动画 — 从右下方向左上方滑入 + 淡入 + 缩放
const enterBubbleKeyframes = keyframes`
  from {
    transform: translate3d(14px, 18px, 0) scale(0.93);
    opacity: 0;
  }
  to {
    transform: translate3d(0, 0, 0) scale(1);
    opacity: 1;
  }
`;

// info 助手消息进入动画 — 从下方向上滑入 + 淡入
const enterAssistantKeyframes = keyframes`
  from {
    transform: translate3d(0, 8px, 0);
    opacity: 0;
  }
  to {
    transform: translate3d(0, 0, 0);
    opacity: 1;
  }
`;

// ──────────────────────────────────────────────
// 动画变体 → CSS 映射
// ──────────────────────────────────────────────

// info 变体对应的动画 CSS（含 transform-origin、animation 属性）
const motionCssMap: Record<
  MessageEnterMotionVariant,
  ReturnType<typeof css>
> = {
  'user-inline': css`
    transform-origin: left top;
    animation: ${enterInlineKeyframes} 280ms cubic-bezier(0.16, 1, 0.3, 1) both;
  `,
  'user-bubble': css`
    transform-origin: right bottom;
    animation: ${enterBubbleKeyframes} 320ms cubic-bezier(0.16, 1, 0.3, 1) both;
  `,
  assistant: css`
    transform-origin: left top;
    animation: ${enterAssistantKeyframes} 200ms cubic-bezier(0.16, 1, 0.3, 1)
      both;
  `,
};

/**
 * getMotionCss — 根据动画变体获取对应的 styled-components css 片段。
 *
 * @param variant - 消息进入动画变体
 * @returns 动画 CSS 片段（含 @keyframes 引用）
 */
export function getMotionCss(
  variant: MessageEnterMotionVariant,
): ReturnType<typeof css> {
  return motionCssMap[variant];
}

// info 偏好减少动效时禁用动画
const reducedMotionCss = css`
  transform: none;
  animation: none;
`;

/**
 * AnimatedMessageContainer — 消息进入动画容器。
 *
 * 当 $variant 非空时，对子元素应用对应的进入动画。
 * 动画仅播放一次（both 填充模式），播放完成后保持最终状态。
 * 遵循 prefers-reduced-motion 媒体查询，减少动效时禁用。
 */
export const AnimatedMessageContainer = styled.div<{
  $variant?: MessageEnterMotionVariant;
}>`
  ${({ $variant }) => {
    if (!$variant) return '';
    return motionCssMap[$variant];
  }}

  @media (prefers-reduced-motion: reduce) {
    ${({ $variant }) => ($variant ? reducedMotionCss : '')}
  }
`;
