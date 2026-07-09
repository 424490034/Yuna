import React from 'react';
import { Select, Slider } from 'antd';
import { Form } from '../../../../../components/Form';
import { WallpaperAttachConfigType } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  ConfigGroup,
  GroupTitle,
  GroupDivider,
  ConfigItem,
  ConfigLabel,
  ConfigControl,
  SliderWrapper,
  SliderValue,
  WinVersionAlert,
  AlertIcon,
  AlertText,
} from './Styles';

// info 圆角偏好选项
const CornerPreferenceOptions = [
  { label: '默认（系统决定）', value: 0 },
  { label: '不圆角', value: 1 },
  { label: '小圆角', value: 2 },
  { label: '更小圆角', value: 3 },
];

// info 窗口外观配置组件 Props
type WindowAppearanceConfigProps = {
  // info 当前配置
  config: WallpaperAttachConfigType;
  // info 字段可见性
  visibility: {
    cornerPreference: boolean;
    windowTransparency: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    cornerPreference: boolean;
    windowTransparency: boolean;
  };
};

// info 窗口外观配置组件
export const WindowAppearanceConfig: React.FC<WindowAppearanceConfigProps> = ({
  config,
  visibility,
  disabledState,
}) => {
  // info Win10 显示兼容性提示
  if (!visibility.cornerPreference && !visibility.windowTransparency) {
    return (
      <WinVersionAlert>
        <AlertIcon>ℹ️</AlertIcon>
        <AlertText>
          部分高级选项（圆角偏好、窗口透明度）仅在 Windows 11
          下可用。当前系统使用默认值。
        </AlertText>
      </WinVersionAlert>
    );
  }

  return (
    <ConfigGroup>
      <GroupTitle>窗口外观</GroupTitle>
      <GroupDivider />
      {visibility.cornerPreference && (
        <ConfigItem>
          <ConfigLabel>圆角偏好</ConfigLabel>
          <ConfigControl>
            <Form.Item name="cornerPreference" noStyle>
              <Select
                options={CornerPreferenceOptions}
                disabled={disabledState.cornerPreference}
                style={{ width: 180 }}
                popupMatchSelectWidth={false}
              />
            </Form.Item>
          </ConfigControl>
        </ConfigItem>
      )}
      {visibility.windowTransparency && (
        <ConfigItem>
          <ConfigLabel>窗口透明度</ConfigLabel>
          <ConfigControl>
            <SliderWrapper>
              <Form.Item name="windowTransparency" noStyle>
                <Slider
                  min={10}
                  max={255}
                  disabled={disabledState.windowTransparency}
                  style={{ width: 300 }}
                  styles={{
                    tracks: {
                      background:
                        'linear-gradient(to right, #009CFF 0%, #00FAFF 100%)',
                      height: '4px',
                    },
                    rail: {
                      backgroundColor: 'rgba(255, 255, 255, 0.2)',
                      height: '4px',
                    },
                  }}
                />
              </Form.Item>
              <SliderValue>{config.windowTransparency}</SliderValue>
            </SliderWrapper>
          </ConfigControl>
        </ConfigItem>
      )}
    </ConfigGroup>
  );
};
