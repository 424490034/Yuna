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

// info 自动暂停配置组件 Props
type AutoPauseConfigProps = {
  // info 当前配置
  config: WallpaperAttachConfigType;
  // info 字段可见性
  visibility: {
    idlePause: boolean;
    idlePauseThreshold: boolean;
    batterySaverPause: boolean;
    lockScreenPause: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    idlePause: boolean;
    idlePauseThreshold: boolean;
    batterySaverPause: boolean;
    lockScreenPause: boolean;
  };
};

// info 自动暂停配置组件
export const AutoPauseConfig: React.FC<AutoPauseConfigProps> = ({
  config,
  visibility,
  disabledState,
}) => {
  // info 是否存在可见自动暂停配置
  const anyVisible =
    visibility.idlePause ||
    visibility.batterySaverPause ||
    visibility.lockScreenPause;
  if (!anyVisible) {
    return null;
  }

  return (
    <ConfigGroup>
      <GroupTitle>自动暂停</GroupTitle>
      <GroupDivider />
      {visibility.idlePause && (
        <>
          <ConfigItem>
            <ConfigLabel>空闲暂停</ConfigLabel>
            <ConfigControl>
              <Form.Item name="idlePause" valuePropName="checked" noStyle>
                <Switch
                  disabled={disabledState.idlePause}
                  checkedChildren="开启"
                  unCheckedChildren="关闭"
                />
              </Form.Item>
            </ConfigControl>
          </ConfigItem>
          <ConfigHint>
            用户长时间未操作时自动暂停壁纸，节省电量和资源
          </ConfigHint>
          {visibility.idlePauseThreshold && (
            <ConfigItem>
              <ConfigLabel>空闲阈值</ConfigLabel>
              <ConfigControl>
                <SliderWrapper>
                  <Form.Item name="idlePauseThreshold" noStyle>
                    <Slider
                      min={60}
                      max={3600}
                      step={30}
                      style={{ width: 300 }}
                      disabled={disabledState.idlePauseThreshold}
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
                  <SliderValue>{config.idlePauseThreshold}秒</SliderValue>
                </SliderWrapper>
              </ConfigControl>
            </ConfigItem>
          )}
        </>
      )}
      {visibility.batterySaverPause && (
        <>
          <ConfigItem>
            <ConfigLabel>节电模式暂停</ConfigLabel>
            <ConfigControl>
              <Form.Item
                name="batterySaverPause"
                valuePropName="checked"
                noStyle
              >
                <Switch
                  disabled={disabledState.batterySaverPause}
                  checkedChildren="开启"
                  unCheckedChildren="关闭"
                />
              </Form.Item>
            </ConfigControl>
          </ConfigItem>
          <ConfigHint>
            系统进入节电模式时自动暂停壁纸，延长笔记本续航
          </ConfigHint>
        </>
      )}
      {visibility.lockScreenPause && (
        <>
          <ConfigItem>
            <ConfigLabel>锁屏暂停</ConfigLabel>
            <ConfigControl>
              <Form.Item name="lockScreenPause" valuePropName="checked" noStyle>
                <Switch
                  disabled={disabledState.lockScreenPause}
                  checkedChildren="开启"
                  unCheckedChildren="关闭"
                />
              </Form.Item>
            </ConfigControl>
          </ConfigItem>
          <ConfigHint>系统锁屏时自动暂停壁纸，解锁后自动恢复</ConfigHint>
        </>
      )}
    </ConfigGroup>
  );
};
