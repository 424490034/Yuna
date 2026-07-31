import styled, { css } from 'styled-components';

// kind 对应颜色映射
export const kindColors: Record<string, { bg: string; color: string; border: string }> = {
  file:     { bg: 'hsla(199, 89%, 48%, 0.12)', color: '#0ea5e9', border: 'hsla(199, 89%, 48%, 0.3)' },
  model:    { bg: 'hsla(271, 91%, 65%, 0.12)', color: '#8b5cf6', border: 'hsla(271, 91%, 65%, 0.3)' },
  knowledge: { bg: 'hsla(160, 84%, 39%, 0.12)', color: '#10b981', border: 'hsla(160, 84%, 39%, 0.3)' },
  command:  { bg: 'hsla(35, 92%, 55%, 0.12)', color: '#f59e0b', border: 'hsla(35, 92%, 55%, 0.3)' },
  reference: { bg: 'hsla(217, 91%, 60%, 0.12)', color: '#3b82f6', border: 'hsla(217, 91%, 60%, 0.3)' },
};

export const TokenWrapper = styled.span<{ $kind: string; $loading?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  line-height: 1;

  /* 根据 kind 动态着色 */
  ${({ $kind }) => {
    const k = kindColors[$kind] || kindColors.file;
    return css`
      background: ${k.bg};
      color: ${k.color};
      border: 0.5px solid ${k.border};
    `;
  }}

  /* 加载状态：脉冲动画 */
  ${({ $loading }) =>
    $loading &&
    css`
      animation: tokenPulse 1.5s ease-in-out infinite;
      opacity: 0.7;
    `}

  animation: tokenFadeIn 0.2s ease;

  @keyframes tokenFadeIn {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes tokenPulse {
    0%, 100% {
      opacity: 0.7;
    }
    50% {
      opacity: 1;
    }
  }

  &:hover {
    opacity: 0.85;
  }

  /* 选中状态 */
  &.ProseMirror-selectednode {
    outline: 2px solid var(--primary, #1677ff);
    outline-offset: 1px;
  }
`;

// info Token 图标容器
export const TokenIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  line-height: 1;
  flex-shrink: 0;
`;

export const RemoveButton = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s;

  /* 父级 hover 时显示 */
  ${TokenWrapper}:hover & {
    opacity: 0.7;
  }

  &:hover {
    opacity: 1 !important;
    background: rgba(0, 0, 0, 0.1);
  }
`;