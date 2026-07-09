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

// info 窗口覆盖检测配置组件 Props
type SmartPerformanceConfigProps = {
  // info 当前配置
  config: WallpaperAttachConfigType;
  // info 字段可见性
  visibility: {
    smartPerformance: boolean;
    smartPerformanceInterval: boolean;
    smartPerformanceThreshold: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    smartPerformance: boolean;
    smartPerformanceInterval: boolean;
    smartPerformanceThreshold: boolean;
  };
};

// info 窗口覆盖检测配置组件
export const SmartPerformanceConfig: React.FC<SmartPerformanceConfigProps> = ({
  config,
  visibility,
  disabledState,
}) => {
  if (!visibility.smartPerformance) {
    return null;
  }

  return (
    <ConfigGroup>
      <GroupTitle>窗口覆盖检测</GroupTitle>
      <GroupDivider />
      <ConfigItem>
        <ConfigLabel>覆盖自动暂停</ConfigLabel>
        <ConfigControl>
          <Form.Item name="smartPerformance" valuePropName="checked" noStyle>
            <Switch
              disabled={disabledState.smartPerformance}
              checkedChildren="开启"
              unCheckedChildren="关闭"
            />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
      <ConfigHint>
        当窗口大面积覆盖桌面时自动暂停壁纸，节省 GPU/CPU 资源
      </ConfigHint>
      {visibility.smartPerformanceInterval && (
        <ConfigItem>
          <ConfigLabel>检测间隔</ConfigLabel>
          <ConfigControl>
            <SliderWrapper>
              <Form.Item name="smartPerformanceInterval" noStyle>
                <Slider
                  min={1000}
                  max={10000}
                  step={500}
                  style={{ width: 300 }}
                  disabled={disabledState.smartPerformanceInterval}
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
              <SliderValue>{config.smartPerformanceInterval}ms</SliderValue>
            </SliderWrapper>
          </ConfigControl>
        </ConfigItem>
      )}
      {visibility.smartPerformanceThreshold && (
        <ConfigItem>
          <ConfigLabel>覆盖阈值</ConfigLabel>
          <ConfigControl>
            <SliderWrapper>
              <Form.Item
                name="smartPerformanceThreshold"
                getValueProps={(v: number) => ({ value: Math.round(v * 100) })}
                normalize={(v: number) => v / 100}
                noStyle
              >
                <Slider
                  min={50}
                  max={100}
                  step={5}
                  style={{ width: 300 }}
                  disabled={disabledState.smartPerformanceThreshold}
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
                {Math.round(config.smartPerformanceThreshold * 100)}%
              </SliderValue>
            </SliderWrapper>
          </ConfigControl>
        </ConfigItem>
      )}
    </ConfigGroup>
  );
};
