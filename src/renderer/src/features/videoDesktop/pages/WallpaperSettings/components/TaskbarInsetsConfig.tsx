import React from 'react';
import { Switch } from 'antd';
import { Form } from '../../../../../components/Form';
import {
  ConfigGroup,
  GroupTitle,
  GroupDivider,
  ConfigItem,
  ConfigLabel,
  ConfigControl,
  ConfigHint,
} from './Styles';

// info 任务栏内边距配置组件 Props
type TaskbarInsetsConfigProps = {
  // info 字段可见性
  visibility: {
    taskbarInsetsEnabled: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    taskbarInsetsEnabled: boolean;
  };
};

// info 任务栏内边距配置组件
// info 控制壁纸是否避开任务栏，关闭后壁纸将占满整个屏幕
export const TaskbarInsetsConfig: React.FC<TaskbarInsetsConfigProps> = ({
  visibility,
  disabledState,
}) => {
  if (!visibility.taskbarInsetsEnabled) {
    return null;
  }

  return (
    <ConfigGroup>
      <GroupTitle>任务栏内边距</GroupTitle>
      <GroupDivider />
      <ConfigItem>
        <ConfigLabel>壁纸避开任务栏</ConfigLabel>
        <ConfigControl>
          <Form.Item name="taskbarInsetsEnabled" valuePropName="checked" noStyle>
            <Switch
              disabled={disabledState.taskbarInsetsEnabled}
              checkedChildren="开启"
              unCheckedChildren="关闭"
            />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
      <ConfigHint>
        开启后壁纸将为任务栏留出空间，关闭后壁纸将延伸到屏幕边缘
      </ConfigHint>
    </ConfigGroup>
  );
};
