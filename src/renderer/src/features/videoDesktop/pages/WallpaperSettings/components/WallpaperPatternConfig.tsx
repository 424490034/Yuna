import React from 'react';
import { Select } from 'antd';
import { Form } from '../../../../../components/Form';
import {
  WallpaperAttachConfigType,
  WallpaperPatternType,
  WallpaperPerformanceModeType,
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
import { ThemeColorInput } from './ThemeColorField';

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

  if (
    !visibility.wallpaperPattern &&
    !visibility.visualizationThemeColor &&
    !visibility.performanceMode
  ) {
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
        主题色作用于全部音频可视化动效，默认白色，支持色彩选择、七彩流转与双色渐变
      </ConfigHint>
    </ConfigGroup>
  );
};
