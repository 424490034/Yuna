import React from 'react';
import { Switch, Slider } from 'antd';
import { Form } from '../../../../../components/Form';
import { WallpaperAttachConfigType } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import {
  ConfigGroup,
  GroupTitle,
  GroupDivider,
  ConfigItem,
  ConfigLabel,
  ConfigControl,
  ConfigHint,
  SliderWrapper,
  SliderValue,
} from './Styles';

// info 进程级音量控制配置组件 Props
type WallpaperVolumeConfigProps = {
  // info 当前配置
  config: WallpaperAttachConfigType;
  // info 字段可见性
  visibility: {
    wallpaperVolume: boolean;
    wallpaperMuted: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    wallpaperMuted: boolean;
    wallpaperVolume: boolean;
  };
};

// info 进程级音量控制配置组件
export const WallpaperVolumeConfig: React.FC<WallpaperVolumeConfigProps> = ({
  config,
  visibility,
  disabledState,
}) => {
  if (!visibility.wallpaperVolume && !visibility.wallpaperMuted) {
    return null;
  }

  return (
    <ConfigGroup>
      <GroupTitle>壁纸音量</GroupTitle>
      <GroupDivider />
      {visibility.wallpaperMuted && (
        <ConfigItem>
          <ConfigLabel>静音</ConfigLabel>
          <ConfigControl>
            <Form.Item name="wallpaperMuted" valuePropName="checked" noStyle>
              <Switch
                disabled={disabledState.wallpaperMuted}
                checkedChildren="静音"
                unCheckedChildren="有声"
              />
            </Form.Item>
          </ConfigControl>
        </ConfigItem>
      )}
      {visibility.wallpaperVolume && (
        <ConfigItem>
          <ConfigLabel>进程音量</ConfigLabel>
          <ConfigControl>
            <SliderWrapper>
              <Form.Item
                name="wallpaperVolume"
                getValueProps={(v: number) => ({ value: Math.round(v * 100) })}
                normalize={(v: number) => v / 100}
                noStyle
              >
                <Slider
                  min={0}
                  max={100}
                  step={1}
                  style={{ width: 300 }}
                  disabled={disabledState.wallpaperVolume}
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
              <SliderValue>
                {Math.round(config.wallpaperVolume * 100)}%
              </SliderValue>
            </SliderWrapper>
          </ConfigControl>
        </ConfigItem>
      )}
      <ConfigHint>独立控制壁纸进程的系统音量，不影响其他应用</ConfigHint>
    </ConfigGroup>
  );
};
