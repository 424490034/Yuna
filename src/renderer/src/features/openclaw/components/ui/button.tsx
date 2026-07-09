/**
 * Button Component
 * 柔和渐变+光效设计系统
 * 基于 antd Button 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Button as AntdButton, ButtonProps as AntdButtonProps } from 'antd';
import { CSSProperties } from 'react';

type ButtonVariant =
  | 'default'
  | 'destructive'
  | 'outline'
  | 'secondary'
  | 'ghost'
  | 'link'
  | 'gradient';
type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

interface ButtonProps extends Omit<
  AntdButtonProps,
  'variant' | 'size' | 'type'
> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  asChild?: boolean;
  type?: 'button' | 'submit' | 'reset';
}

const variantTypeMap: Record<ButtonVariant, AntdButtonProps['type']> = {
  default: 'primary',
  destructive: 'primary',
  outline: 'default',
  secondary: 'default',
  ghost: 'text',
  link: 'link',
  gradient: 'primary',
};

const sizeMap: Record<ButtonSize, 'small' | 'middle' | 'large' | undefined> = {
  default: 'middle',
  sm: 'small',
  lg: 'large',
  icon: 'middle',
};

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'default',
      size = 'default',
      asChild: _asChild,
      type = 'button',
      className,
      style,
      ...props
    },
    ref,
  ) => {
    const antdType = variantTypeMap[variant];
    const antdSize = sizeMap[size];
    const isDestructive = variant === 'destructive';
    const isGradient = variant === 'gradient';
    const isSecondary = variant === 'secondary';
    const isGhost = variant === 'ghost';

    const getVariantStyle = (): CSSProperties => {
      if (isGradient) {
        return {
          background: 'var(--gradient-primary)',
          color: 'hsl(var(--primary-foreground))',
          border: 'none',
          boxShadow: 'var(--shadow-primary)',
          backgroundImage: 'none',
        };
      }
      if (isSecondary) {
        return {
          background: 'hsl(var(--secondary))',
          borderColor: 'transparent',
          color: 'hsl(var(--secondary-foreground))',
        };
      }
      if (isGhost) {
        return {
          background: 'transparent',
          borderColor: 'transparent',
          color: 'hsl(var(--foreground))',
        };
      }
      return {};
    };

    return (
      <AntdButton
        ref={ref}
        type={antdType}
        htmlType={type}
        size={antdSize}
        danger={isDestructive}
        className={className}
        style={{
          borderRadius: '9999px',
          transition: 'all var(--duration-normal) var(--ease-out)',
          ...getVariantStyle(),
          ...(size === 'icon' && {
            width: 40,
            height: 40,
            padding: 0,
            borderRadius: '50%',
          }),
          ...style,
        }}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button };
export type { ButtonProps };
