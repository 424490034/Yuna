/**
 * Input Component
 * 柔和渐变+光效设计系统
 * 基于 antd Input 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Input as AntdInput, InputProps as AntdInputProps, InputRef } from 'antd';
import { CSSProperties } from 'react';

/* antd TextArea ref 类型 */
type TextAreaRefType = React.ComponentRef<typeof AntdInput.TextArea>;

interface InputProps extends Omit<AntdInputProps, 'variant'> {
  variant?: 'default' | 'filled' | 'outlined';
}

const Input = React.forwardRef<InputRef, InputProps>(
  ({ className, style, variant = 'default', ...props }, ref) => {
    const getVariantStyle = (): CSSProperties => {
      if (variant === 'outlined') {
        return {
          background: 'transparent',
          border: '1px solid hsl(var(--border))',
          borderRadius: '8px',
        };
      }
      if (variant === 'filled') {
        return {
          background: 'hsl(var(--muted) / 0.6)',
          border: '1px solid transparent',
          borderRadius: '8px',
        };
      }
      return {
        background: 'hsl(var(--background))',
        border: '1px solid hsl(var(--border) / 0.5)',
        borderRadius: '8px',
      };
    };

    return (
      <AntdInput
        ref={ref}
        className={className}
        style={{
          transition: 'all var(--duration-normal) var(--ease-out)',
          ...getVariantStyle(),
          ...style,
        }}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

interface TextAreaProps extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'variant'> {
  ref?: React.Ref<TextAreaRefType>;
  variant?: 'default' | 'filled' | 'outlined';
}

const TextArea = React.forwardRef<TextAreaRefType, TextAreaProps>(
  ({ className, style, variant = 'default', ...props }, ref) => {
    const getVariantStyle = (): CSSProperties => {
      if (variant === 'filled') {
        return {
          background: 'hsl(var(--muted) / 0.6)',
          border: '1px solid transparent',
          borderRadius: '8px',
        };
      }
      if (variant === 'outlined') {
        return {
          background: 'transparent',
          border: '1px solid hsl(var(--border))',
          borderRadius: '8px',
        };
      }
      return {
        background: 'hsl(var(--background))',
        border: '1px solid hsl(var(--border) / 0.5)',
        borderRadius: '8px',
      };
    };

    return (
      <AntdInput.TextArea
        ref={ref}
        className={className}
        style={{
          transition: 'all var(--duration-normal) var(--ease-out)',
          ...getVariantStyle(),
          ...style,
        }}
        {...props}
      />
    );
  },
);
TextArea.displayName = 'TextArea';

interface PasswordProps extends Omit<AntdInputProps, 'variant'> {
  ref?: React.Ref<InputRef>;
  variant?: 'default' | 'filled' | 'outlined';
}

const Password = React.forwardRef<InputRef, PasswordProps>(
  ({ className, style, variant = 'default', ...props }, ref) => {
    const getVariantStyle = (): CSSProperties => {
      if (variant === 'filled') {
        return {
          background: 'hsl(var(--muted) / 0.6)',
          border: '1px solid transparent',
          borderRadius: '8px',
        };
      }
      if (variant === 'outlined') {
        return {
          background: 'transparent',
          border: '1px solid hsl(var(--border))',
          borderRadius: '8px',
        };
      }
      return {
        background: 'hsl(var(--background))',
        border: '1px solid hsl(var(--border) / 0.5)',
        borderRadius: '8px',
      };
    };

    return (
      <AntdInput.Password
        ref={ref}
        className={className}
        style={{
          transition: 'all var(--duration-normal) var(--ease-out)',
          ...getVariantStyle(),
          ...style,
        }}
        {...props}
      />
    );
  },
);
Password.displayName = 'Password';

export { Input, TextArea, Password };
export type { InputProps };
