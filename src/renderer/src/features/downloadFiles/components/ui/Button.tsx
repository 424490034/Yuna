import React from 'react';
import styled, { css, keyframes } from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 按钮视觉变体 */
export type DownloaderButtonVariant =
  | 'primary'
  | 'outline'
  | 'ghost'
  | 'destructive'
  | 'link';

/** 按钮尺寸 */
export type DownloaderButtonSize = 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm';

/** 按钮属性 */
export interface DownloaderButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** 视觉变体 */
  variant?: DownloaderButtonVariant;
  /** 尺寸 */
  size?: DownloaderButtonSize;
  /** 是否加载中 */
  loading?: boolean;
  /** 是否占满宽度 */
  block?: boolean;
}

/** 加载旋转动画 */
const spin = keyframes`
  to {
    transform: rotate(360deg);
  }
`;

/** 尺寸样式 */
const sizeStyles = {
  xs: css`
    height: 28px;
    padding: 0 10px;
    font-size: ${DownloaderTheme.fontSize.tiny};
    gap: 6px;
  `,
  sm: css`
    height: 34px;
    padding: 0 14px;
    font-size: ${DownloaderTheme.fontSize.small};
    gap: 8px;
  `,
  md: css`
    height: 40px;
    padding: 0 16px;
    font-size: ${DownloaderTheme.fontSize.body};
    gap: 10px;
  `,
  icon: css`
    width: 32px;
    height: 32px;
    padding: 0;
  `,
  'icon-sm': css`
    width: 28px;
    height: 28px;
    padding: 0;
  `,
} as const;

/** 变体样式 */
const variantStyles = {
  primary: css`
    background: var(--dl-accent-strong);
    color: var(--dl-accent-contrast);
    border: 1px solid transparent;

    &:hover:not(:disabled) {
      opacity: 0.9;
    }
  `,
  outline: css`
    background: var(--dl-background);
    color: var(--dl-foreground);
    border: 1px solid var(--dl-border);

    &:hover:not(:disabled) {
      background: var(--dl-accent);
    }
  `,
  ghost: css`
    background: transparent;
    color: var(--dl-foreground);
    border: 1px solid transparent;

    &:hover:not(:disabled) {
      background: var(--dl-accent);
    }
  `,
  destructive: css`
    background: var(--dl-destructive);
    color: #ffffff;
    border: 1px solid transparent;

    &:hover:not(:disabled) {
      opacity: 0.9;
    }
  `,
  link: css`
    background: transparent;
    color: var(--dl-foreground);
    border: 1px solid transparent;
    text-decoration: underline;
    text-underline-offset: 3px;

    &:hover:not(:disabled) {
      opacity: 0.8;
    }
  `,
} as const;

/** 按钮根元素 */
const Root = styled.button<{
  $variant: DownloaderButtonVariant;
  $size: DownloaderButtonSize;
  $block?: boolean;
}>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: 6px;
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1;
  cursor: pointer;
  outline: none;
  transition: background-color 120ms ease, opacity 120ms ease,
    border-color 120ms ease;
  white-space: nowrap;
  ${(props) => sizeStyles[props.$size]}
  ${(props) => variantStyles[props.$variant]}
  width: ${(props) => (props.$block ? '100%' : undefined)};

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 加载指示器 */
const Spinner = styled.span<{ $size: DownloaderButtonSize }>`
  width: ${(props) => (props.$size === 'xs' ? '10px' : '12px')};
  height: ${(props) => (props.$size === 'xs' ? '10px' : '12px')};
  border-radius: 50%;
  border: 2px solid currentColor;
  border-top-color: transparent;
  animation: ${spin} 700ms linear infinite;
`;

/**
 * 下载中心按钮
 * @param props 按钮属性
 * @returns 按钮元素
 */
export const DownloaderButton: React.FC<DownloaderButtonProps> = ({
  variant = 'outline',
  size = 'sm',
  loading = false,
  block = false,
  disabled,
  children,
  ...rest
}: DownloaderButtonProps) => {
  return (
    <Root
      type="button"
      $variant={variant}
      $size={size}
      $block={block}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Spinner $size={size} aria-hidden="true" /> : null}
      {children}
    </Root>
  );
};
