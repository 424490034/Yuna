/**
 * Separator Component
 * 基于 antd Divider 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Divider } from 'antd';

interface SeparatorProps extends React.HTMLAttributes<HTMLDivElement> {
  orientation?: 'horizontal' | 'vertical';
  decorative?: boolean;
}

const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  (
    {
      orientation = 'horizontal',
      decorative: _decorative,
      className,
      style,
      ...props
    },
    ref,
  ) => {
    return (
      <div ref={ref} {...props}>
        <Divider
          type={orientation === 'vertical' ? 'vertical' : 'horizontal'}
          className={className}
          style={{
            margin: orientation === 'horizontal' ? '16px 0' : '0 16px',
            ...style,
          }}
        />
      </div>
    );
  },
);
Separator.displayName = 'Separator';

export { Separator };
