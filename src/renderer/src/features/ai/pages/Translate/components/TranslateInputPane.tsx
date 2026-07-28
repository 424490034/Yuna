// info 输入面板组件
// info 提供文本输入、快捷键翻译、清空操作
import React from 'react';
import { Button, Tooltip } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import {
  Pane,
  PaneActions,
  PaneBody,
  PaneHeader,
  PaneTitle,
  StyledTextarea,
} from '../styles';

// info 组件 Props
interface TranslateInputPaneProps {
  value: string;
  onChange: (value: string) => void;
  onTranslate: () => void;
  onClear: () => void;
  disabled: boolean;
  isTranslating: boolean;
  placeholder?: string;
}

// info 输入面板组件
export const TranslateInputPane: React.FC<TranslateInputPaneProps> = ({
  value,
  onChange,
  onTranslate,
  onClear,
  disabled,
  isTranslating,
  placeholder = '输入要翻译的文本，或按 Ctrl/⌘ + Enter 快速翻译',
}) => {
  // info 输入框内容变化
  const handleInputChange = React.useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange(event.target.value);
    },
    [onChange],
  );

  return (
    <Pane>
      <PaneHeader>
        <PaneTitle>源文本</PaneTitle>
        <PaneActions>
          <Tooltip title="清空">
            <Button
              size="small"
              type="text"
              icon={<DeleteOutlined />}
              onClick={onClear}
              disabled={disabled || isTranslating}
            />
          </Tooltip>
        </PaneActions>
      </PaneHeader>
      <PaneBody>
        <StyledTextarea
          value={value}
          onChange={handleInputChange}
          placeholder={placeholder}
          disabled={isTranslating}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              onTranslate();
            }
          }}
        />
      </PaneBody>
    </Pane>
  );
};