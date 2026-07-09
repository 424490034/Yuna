/**
 * Badge Component
 * 基于 antd Tag 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Tag } from 'antd';

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning';

interface BadgeProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
}

const variantColorMap: Record<BadgeVariant, string> = {
  default: 'blue',
  secondary: 'default',
  destructive: 'error',
  outline: 'default',
  success: 'success',
  warning: 'warning',
};

function Badge({ variant = 'default', className, style, ...props }: BadgeProps) {
  const color = variantColorMap[variant];

  return (
    <Tag
      color={color}
      className={className}
      style={{
        borderRadius: '9999px',
        fontSize: '12px',
        fontWeight: 600,
        padding: '2px 10px',
        border: variant === 'outline' ? '1px solid' : 'none',
        ...style,
      }}
      {...props}
    />
  );
}

export { Badge };
export type { BadgeProps };
