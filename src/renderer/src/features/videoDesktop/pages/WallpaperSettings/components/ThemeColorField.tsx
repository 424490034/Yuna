import React, { useCallback, useRef } from 'react';
import { ColorPicker, Checkbox } from 'antd';
import type { Color } from 'antd/es/color-picker';
import type { CheckboxChangeEvent } from 'antd/es/checkbox';
import styled from 'styled-components';
import { Form } from '../../../../../components/Form';
import {
  VISUALIZATION_THEME_RAINBOW,
  DEFAULT_VISUALIZATION_THEME_COLOR,
  DEFAULT_VISUALIZATION_GRADIENT_COLOR,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

// info 主题色选择控件行
const ThemeColorControlRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 12px;

  .ant-color-picker-trigger {
    width: 140px;
  }
`;

// info 主题色输入组件属性
type ThemeColorInputProps = {
  // info 当前主题色
  value?: string;
  // info 值变更回调
  onChange?: (value: string) => void;
  // info 是否禁用
  disabled?: boolean;
};

// info 主题色输入组件：支持颜色板选色、七彩模式与渐变色配置
export const ThemeColorInput: React.FC<ThemeColorInputProps> = ({
  value = DEFAULT_VISUALIZATION_THEME_COLOR,
  onChange,
  disabled,
}) => {
  // info 表单实例，用于读写渐变色相关字段
  const form = Form.useFormInstance();
  // info 是否开启渐变色
  const gradientEnabled = !!Form.useWatch(
    'visualizationThemeGradientEnabled',
    form,
  );
  // info 渐变第二颜色
  const gradientColor =
    (Form.useWatch('visualizationThemeGradientColor', form) as
      | string
      | undefined) || DEFAULT_VISUALIZATION_GRADIENT_COLOR;
  // info 是否处于七彩模式
  const isRainbow = value === VISUALIZATION_THEME_RAINBOW;
  // info 记录七彩模式前的最近一次自定义颜色
  const lastColorRef = useRef(
    isRainbow ? DEFAULT_VISUALIZATION_THEME_COLOR : value,
  );
  if (!isRainbow) {
    lastColorRef.current = value;
  }

  // info 主题色颜色板选色完成回调
  const handleColorChange = useCallback(
    (color: Color) => {
      const hex = color.toHexString();
      lastColorRef.current = hex;
      onChange?.(hex);
    },
    [onChange],
  );

  // info 七彩模式开关回调
  const handleRainbowChange = useCallback(
    (event: CheckboxChangeEvent) => {
      const checked = event.target.checked;
      onChange?.(checked ? VISUALIZATION_THEME_RAINBOW : lastColorRef.current);
      if (checked) {
        form.setFieldValue('visualizationThemeGradientEnabled', false);
      }
    },
    [form, onChange],
  );

  // info 渐变色开关回调
  const handleGradientToggleChange = useCallback(
    (event: CheckboxChangeEvent) => {
      const checked = event.target.checked;
      form.setFieldValue('visualizationThemeGradientEnabled', checked);
      if (checked && isRainbow) {
        onChange?.(lastColorRef.current);
      }
    },
    [form, isRainbow, onChange],
  );

  // info 渐变第二颜色选色完成回调
  const handleGradientColorChange = useCallback(
    (color: Color) => {
      form.setFieldValue('visualizationThemeGradientColor', color.toHexString());
    },
    [form],
  );

  return (
    <ThemeColorControlRow>
      <Form.Item name="visualizationThemeGradientEnabled" noStyle hidden>
        <input />
      </Form.Item>
      <Form.Item name="visualizationThemeGradientColor" noStyle hidden>
        <input />
      </Form.Item>
      <ColorPicker
        value={isRainbow ? DEFAULT_VISUALIZATION_THEME_COLOR : value}
        disabled={disabled || isRainbow}
        showText
        onChangeComplete={handleColorChange}
      />
      <Checkbox
        checked={isRainbow}
        disabled={disabled}
        onChange={handleRainbowChange}
      >
        七彩
      </Checkbox>
      <Checkbox
        checked={gradientEnabled}
        disabled={disabled || isRainbow}
        onChange={handleGradientToggleChange}
      >
        渐变
      </Checkbox>
      {gradientEnabled && !isRainbow && (
        <ColorPicker
          value={gradientColor}
          disabled={disabled}
          showText
          onChangeComplete={handleGradientColorChange}
        />
      )}
    </ThemeColorControlRow>
  );
};
