/**
 * Switch Component
 * 基于 antd Switch 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Switch as AntdSwitch, SwitchProps as AntdSwitchProps } from 'antd';

interface SwitchProps extends Omit<AntdSwitchProps, 'checked' | 'onChange'> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  ref?: React.Ref<HTMLButtonElement>;
}

const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  ({ checked, onCheckedChange, className, style, ...props }, ref) => {
    return (
      <AntdSwitch
        ref={ref}
        checked={checked}
        onChange={onCheckedChange}
        className={className}
        style={style}
        {...props}
      />
    );
  }
);
Switch.displayName = 'Switch';

export { Switch };
