/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Textarea Component
 * 基于 antd Input.TextArea 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Input } from 'antd';

const { TextArea: AntdTextArea } = Input;

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: React.Ref<HTMLTextAreaElement>;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, style, ...props }, ref) => {
    /* 内部ref用于获取antd组件实例 */
    const internalRef = React.useRef<any>(null);

    React.useImperativeHandle(ref, () => {
      /* 从antd TextArea实例中提取原生textarea元素 */
      if (internalRef.current?.resizableTextArea?.textArea) {
        return internalRef.current.resizableTextArea.textArea;
      }
      return null;
    });

    return (
      <AntdTextArea
        ref={internalRef}
        className={className}
        style={{
          minHeight: 80,
          borderRadius: '6px',
          ...style,
        }}
        {...(props as React.ComponentProps<typeof AntdTextArea>)}
      />
    );
  },
);
Textarea.displayName = 'Textarea';

export { Textarea };
