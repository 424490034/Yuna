import React from 'react';
import { Switch } from 'antd';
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
} from './Styles';

// info 桌面层配置组件 Props
type DesktopLayerConfigProps = {
  // info 当前配置
  config: WallpaperAttachConfigType;
  // info 禁用状态
  disabledState: {
    forwardMouseInput: boolean;
    forwardKeyboardInput: boolean;
    mouseFilter: boolean;
  };
};

// info 桌面层配置组件
export const DesktopLayerConfig: React.FC<DesktopLayerConfigProps> = ({
  config,
  disabledState,
}) => {
  return (
    <ConfigGroup>
      <GroupTitle>桌面层配置</GroupTitle>
      <GroupDivider />
      <ConfigItem>
        <ConfigLabel>壁纸图标层级</ConfigLabel>
        <ConfigControl>
          <Form.Item name="aboveIcons" valuePropName="checked" noStyle>
            <Switch checkedChildren="图标上方" unCheckedChildren="图标下方" />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
      <ConfigHint>
        {config.aboveIcons
          ? '壁纸在图标上方，鼠标和键盘输入将被桌面图标层拦截'
          : '壁纸在图标下方，可开启鼠标和键盘输入与壁纸交互'}
      </ConfigHint>
      <ConfigItem>
        <ConfigLabel>鼠标输入转发</ConfigLabel>
        <ConfigControl>
          <Form.Item name="forwardMouseInput" valuePropName="checked" noStyle>
            <Switch
              disabled={disabledState.forwardMouseInput}
              checkedChildren="开启"
              unCheckedChildren="关闭"
            />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
      <ConfigItem>
        <ConfigLabel>键盘输入转发</ConfigLabel>
        <ConfigControl>
          <Form.Item
            name="forwardKeyboardInput"
            valuePropName="checked"
            noStyle
          >
            <Switch
              disabled={disabledState.forwardKeyboardInput}
              checkedChildren="开启"
              unCheckedChildren="关闭"
            />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
      <ConfigItem>
        <ConfigLabel>鼠标过滤模式</ConfigLabel>
        <ConfigControl>
          <Form.Item name="mouseFilter" valuePropName="checked" noStyle>
            <Switch
              disabled={disabledState.mouseFilter}
              checkedChildren="开启"
              unCheckedChildren="关闭"
            />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
    </ConfigGroup>
  );
};
