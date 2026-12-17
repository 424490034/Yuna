import React, { useCallback, useRef } from 'react';
import { Select, ColorPicker, Checkbox } from 'antd';
import type { Color } from 'antd/es/color-picker';
import type { CheckboxChangeEvent } from 'antd/es/checkbox';
import styled from 'styled-components';
import { Form } from '../../../../../components/Form';
import {
  WallpaperAttachConfigType,
  WallpaperPatternType,
  WallpaperPerformanceModeType,
  VISUALIZATION_THEME_RAINBOW,
  DEFAULT_VISUALIZATION_THEME_COLOR,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  ConfigGroup,
  GroupTitle,
  GroupDivider,
  ConfigItem,
  ConfigLabel,
  ConfigControl,
  ConfigHint,
} from './Styles';

// info 主题色选择控件行
const ThemeColorControlRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;

  .ant-color-picker-trigger {
    width: 160px;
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

// info 主题色输入组件：支持颜色板选色与七彩模式切换
const ThemeColorInput: React.FC<ThemeColorInputProps> = ({
  value = DEFAULT_VISUALIZATION_THEME_COLOR,
  onChange,
  disabled,
}) => {
  // info 是否处于七彩模式
  const isRainbow = value === VISUALIZATION_THEME_RAINBOW;
  // info 记录七彩模式前的最近一次自定义颜色
  const lastColorRef = useRef(
    isRainbow ? DEFAULT_VISUALIZATION_THEME_COLOR : value,
  );
  if (!isRainbow) {
    lastColorRef.current = value;
  }

  // info 颜色板选色完成回调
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
      onChange?.(
        event.target.checked
          ? VISUALIZATION_THEME_RAINBOW
          : lastColorRef.current,
      );
    },
    [onChange],
  );

  return (
    <ThemeColorControlRow>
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
    </ThemeColorControlRow>
  );
};

// info 壁纸主题风格选项
const WallpaperPatternOptions: { label: string; value: WallpaperPatternType }[] = [
  { label: '纯壁纸', value: 'pure' },
  { label: 'MacOS 风格', value: 'macos' },
];

// info 壁纸性能模式选项
const PerformanceModeOptions: {
  label: string;
  value: WallpaperPerformanceModeType;
}[] = [
  { label: '常规模式', value: 'normal' },
  { label: '极致模式', value: 'extreme' },
  { label: '节能模式', value: 'powerSaving' },
];

// info 主题风格配置组件 Props
type WallpaperPatternConfigProps = {
  // info 当前配置
  config: WallpaperAttachConfigType;
  // info 字段可见性
  visibility: {
    wallpaperPattern: boolean;
    visualizationThemeColor: boolean;
    performanceMode: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    wallpaperPattern: boolean;
    visualizationThemeColor: boolean;
  };
};

// info 主题风格配置组件
export const WallpaperPatternConfig: React.FC<WallpaperPatternConfigProps> = ({
  config,
  visibility,
  disabledState,
}) => {
  // info 当前性能模式提示文案
  const modeHint = {
    normal: '常规模式：保留完整配置能力，按当前设置运行',
    extreme: '极致模式：强制开启覆盖检测和自动暂停，优先降低被遮挡时的资源消耗',
    powerSaving: '节能模式：仅保留桌面层配置，关闭持续检测和定时任务，性能开销最低',
  }[config.performanceMode];

  if (!visibility.wallpaperPattern && !visibility.performanceMode) {
    return null;
  }

  return (
    <ConfigGroup>
      <GroupTitle>主题风格</GroupTitle>
      <GroupDivider />
      {visibility.wallpaperPattern && (
        <ConfigItem>
          <ConfigLabel>壁纸主题</ConfigLabel>
          <ConfigControl>
            <Form.Item name="wallpaperPattern" noStyle>
              <Select                options={WallpaperPatternOptions}
                disabled={disabledState.wallpaperPattern}
                style={{ width: 180 }}
                popupMatchSelectWidth={false}
              />
            </Form.Item>
          </ConfigControl>
        </ConfigItem>
      )}
      {visibility.visualizationThemeColor && (
        <ConfigItem>
          <ConfigLabel>主题色</ConfigLabel>
          <ConfigControl>
            <Form.Item name="visualizationThemeColor" noStyle>
              <ThemeColorInput disabled={disabledState.visualizationThemeColor} />
            </Form.Item>
          </ConfigControl>
        </ConfigItem>
      )}
      {visibility.performanceMode && (
        <ConfigItem>
          <ConfigLabel>性能模式</ConfigLabel>
          <ConfigControl>
            <Form.Item name="performanceMode" noStyle>
              <Select                options={PerformanceModeOptions}
                style={{ width: 180 }}
                popupMatchSelectWidth={false}
              />
            </Form.Item>
          </ConfigControl>
        </ConfigItem>
      )}
      <ConfigHint>
        {config.wallpaperPattern === 'macos'
          ? 'MacOS 风格：展示菜单栏、Dock 栏等桌面元素'
          : '纯壁纸：仅展示壁纸内容，无额外桌面元素'}
      </ConfigHint>
      <ConfigHint>{modeHint}</ConfigHint>
      <ConfigHint>
        主题色作用于全部音频可视化动效，默认白色，支持色彩选择与七彩流转
      </ConfigHint>
    </ConfigGroup>
  );
};
