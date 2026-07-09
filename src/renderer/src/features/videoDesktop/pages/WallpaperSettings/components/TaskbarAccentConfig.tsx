import React from 'react';
import { Switch, Select } from 'antd';
import { Form } from '../../../../../components/Form';
import { TaskbarAccentState } from '../../../../../../../main/types/native';
import {
  ConfigGroup,
  GroupTitle,
  GroupDivider,
  ConfigItem,
  ConfigLabel,
  ConfigControl,
  ConfigHint,
} from './Styles';

// info 任务栏透明化样式选项
const TaskbarAccentOptions = [
  { label: 'Fluent 透明', value: TaskbarAccentState.Fluent },
  { label: '模糊效果', value: TaskbarAccentState.BlurBehind },
  { label: '渐变透明', value: TaskbarAccentState.TransparentGradient },
  { label: '纯色渐变', value: TaskbarAccentState.Gradient },
];

// info 任务栏透明化配置组件 Props
type TaskbarAccentConfigProps = {
  // info 字段可见性
  visibility: {
    taskbarAccent: boolean;
    taskbarAccentState: boolean;
    taskbarAccentColor: boolean;
  };
  // info 字段禁用状态
  disabledState: {
    taskbarAccent: boolean;
    taskbarAccentState: boolean;
    taskbarAccentColor: boolean;
  };
};

// info 任务栏透明化配置组件
export const TaskbarAccentConfig: React.FC<TaskbarAccentConfigProps> = ({
  visibility,
  disabledState,
}) => {
  if (!visibility.taskbarAccent) {
    return null;
  }

  return (
    <ConfigGroup>
      <GroupTitle>任务栏</GroupTitle>
      <GroupDivider />
      <ConfigItem>
        <ConfigLabel>任务栏透明化</ConfigLabel>
        <ConfigControl>
          <Form.Item name="taskbarAccent" valuePropName="checked" noStyle>
            <Switch
              disabled={disabledState.taskbarAccent}
              checkedChildren="开启"
              unCheckedChildren="关闭"
            />
          </Form.Item>
        </ConfigControl>
      </ConfigItem>
      <ConfigHint>
        壁纸开启时自动设置任务栏透明效果，关闭时恢复默认
      </ConfigHint>
      {visibility.taskbarAccentState && (
        <ConfigItem>
          <ConfigLabel>透明样式</ConfigLabel>
          <ConfigControl>
            <Form.Item name="taskbarAccentState" noStyle>
              <Select
                options={TaskbarAccentOptions}
                disabled={disabledState.taskbarAccentState}
                style={{ width: 180 }}
                popupMatchSelectWidth={false}
              />
            </Form.Item>
          </ConfigControl>
        </ConfigItem>
      )}
    </ConfigGroup>
  );
};
