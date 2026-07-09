/**
 * Progress Component
 * 基于 antd Progress 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Progress as AntdProgress, ProgressProps as AntdProgressProps } from 'antd';

interface ProgressProps extends Omit<AntdProgressProps, 'percent'> {
  value?: number;
  ref?: React.Ref<HTMLDivElement>;
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, style, value, ...props }, ref) => {
    return (
      <div ref={ref} className={className} style={style}>
        <AntdProgress
          percent={value ?? 0}
          showInfo={false}
          strokeColor="hsl(var(--primary))"
          trailColor="hsl(var(--muted))"
          {...props}
        />
      </div>
    );
  }
);
Progress.displayName = 'Progress';

export { Progress };
