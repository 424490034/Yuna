/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Select Component
 * 基于 antd Select 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Select as AntdSelect, SelectProps as AntdSelectProps } from 'antd';

export type SelectProps = AntdSelectProps;

const Select = React.forwardRef<any, SelectProps>(
  ({ className, style, ...props }, ref) => {
    return (
      <AntdSelect
        ref={ref}
        className={className}
        style={{
          width: '100%',
          ...style,
        }}
        {...props}
      />
    );
  },
);
Select.displayName = 'Select';

export { Select };
