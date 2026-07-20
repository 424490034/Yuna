// info Basic Tab — 基础信息：avatar/名称/描述/模型/能力标志/权限模式/心跳
import React, { useState, useCallback } from 'react';
import { Form, Input, Select, Switch, InputNumber, Popover } from 'antd';
import { FormInstance } from 'antd/es/form';
import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

const { TextArea } = Input;

const FieldGroup = styled.div`
  margin-bottom: 16px;
`;

const GroupTitle = styled.div`
  font-size: ${FontSize.Small};
  font-weight: 600;
  color: ${Color.TextColor};
  margin-bottom: 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid ${Color.BorderColorTwo};
`;

const Row = styled.div`
  display: flex;
  gap: 12px;
  align-items: flex-start;
  flex-wrap: wrap;
`;

const AvatarButton = styled.button<{ active?: boolean }>`
  width: 48px;
  height: 48px;
  font-size: 24px;
  border: 2px solid ${(props) => (props.active ? Color.Primary : Color.BorderColorTwo)};
  border-radius: 8px;
  cursor: pointer;
  background: ${Color.Background};
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;

  &:hover {
    border-color: ${Color.Primary};
    background: ${Color.BorderColorTwo};
  }
`;

const EmojiGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
  max-width: 320px;
`;

const EmojiItem = styled.button<{ selected?: boolean }>`
  width: 44px;
  height: 44px;
  font-size: 20px;
  border: 2px solid ${(props) => (props.selected ? Color.Primary : 'transparent')};
  border-radius: 6px;
  cursor: pointer;
  background: ${(props) => (props.selected ? Color.BorderColorTwo : 'transparent')};
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;

  &:hover {
    background: ${Color.BorderColorTwo};
  }
`;

const EMOJI_LIST = [
  '🤖', '🧠', '⚡', '🎯', '📊', '🔍',
  '🛠️', '🎨', '📝', '💡', '🔧', '📦',
  '🚀', '💻', '📈', '🎮', '🖥️', '📱',
  '🌐', '🔬', '📚', '🎵', '🎬', '📷',
];

const Hint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

interface BasicTabProps {
  form: FormInstance;
  modelOptions: { label: string; value: string }[];
  catalogLoading: boolean;
  isEdit: boolean;
}

export const BasicTab: React.FC<BasicTabProps> = ({
  form,
  modelOptions,
  catalogLoading,
  isEdit,
}) => {
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const heartbeatEnabled = Form.useWatch('heartbeatEnabled', form);

  const handleAvatarSelect = useCallback(
    (emoji: string) => {
      form.setFieldsValue({ avatar: emoji });
      setAvatarPickerOpen(false);
    },
    [form],
  );

  return (
    <div>
      {/* 头像 */}
      <FieldGroup>
        <GroupTitle>基本信息</GroupTitle>
        <Form.Item name="avatar" label="头像">
          <Popover
            open={avatarPickerOpen}
            onOpenChange={setAvatarPickerOpen}
            trigger="click"
            placement="bottomLeft"
            content={
              <EmojiGrid>
                {EMOJI_LIST.map((emoji) => (
                  <EmojiItem
                    key={emoji}
                    selected={form.getFieldValue('avatar') === emoji}
                    onClick={() => handleAvatarSelect(emoji)}
                    type="button"
                  >
                    {emoji}
                  </EmojiItem>
                ))}
              </EmojiGrid>
            }
          >
            <AvatarButton type="button" active={avatarPickerOpen}>
              {form.getFieldValue('avatar') || '🤖'}
            </AvatarButton>
          </Popover>
        </Form.Item>

        <Form.Item
          name="name"
          label="名称"
          rules={[{ required: true, message: '请输入名称' }, { max: 20, message: '不超过 20 字符' }]}
        >
          <Input placeholder="如 项目分析员" />
        </Form.Item>

        <Form.Item
          name="slug"
          label="英文标识名称"
          rules={[
            { required: true, message: '请输入英文标识' },
            { max: 50, message: '不超过 50 字符' },
            { pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/, message: '仅允许小写字母/数字/连字符' },
          ]}
        >
          <Input
            placeholder="project-analyzer"
            disabled={isEdit}
            addonBefore="custom:"
          />
        </Form.Item>

        <Form.Item name="description" label="描述（选填）">
          <TextArea rows={2} placeholder="简要描述这个智能体的功能和用途" />
        </Form.Item>
      </FieldGroup>

      {/* 模型选择 */}
      <FieldGroup>
        <GroupTitle>模型配置</GroupTitle>
        <Form.Item name="modelRef" label="主模型（选填，留空 = 继承主 Agent 当前模型）">
          <Select
            placeholder="继承主 Agent 当前模型"
            allowClear
            options={modelOptions}
            loading={catalogLoading}
            showSearch
            filterOption={(input, option) =>
              (option?.label as string ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
        </Form.Item>

        <Form.Item name="planModelRef" label="规划模型（选填，留空 = 不启用规划模式）">
          <Select
            placeholder="不启用规划模式"
            allowClear
            options={modelOptions}
            loading={catalogLoading}
            showSearch
            filterOption={(input, option) =>
              (option?.label as string ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
        </Form.Item>

        <Form.Item name="smallModelRef" label="小模型（选填，留空 = 不启用小模型加速）">
          <Select
            placeholder="不启用小模型加速"
            allowClear
            options={modelOptions}
            loading={catalogLoading}
            showSearch
            filterOption={(input, option) =>
              (option?.label as string ?? '').toLowerCase().includes(input.toLowerCase())
            }
          />
        </Form.Item>
      </FieldGroup>

      {/* 能力标志 */}
      <FieldGroup>
        <GroupTitle>能力标志</GroupTitle>
        <Row>
          <Form.Item name="callableAsSubagent" valuePropName="checked" noStyle>
            <Switch checkedChildren="可调子智能体" unCheckedChildren="不可调" defaultChecked />
          </Form.Item>
          <Hint>作为子智能体被主 Agent 调用</Hint>
        </Row>
        <Row style={{ marginTop: 8 }}>
          <Form.Item name="apiCallable" valuePropName="checked" noStyle>
            <Switch checkedChildren="API 可调用" unCheckedChildren="API 关闭" />
          </Form.Item>
          <Hint>允许通过 API 调用</Hint>
        </Row>
      </FieldGroup>

      {/* 权限模式 */}
      <FieldGroup>
        <GroupTitle>权限模式</GroupTitle>
        <Form.Item name="permissionMode" label="权限模式">
          <Select
            placeholder="选择权限模式"
            options={[
              { label: '默认（default）', value: 'default' },
              { label: '接受编辑（acceptEdits）', value: 'acceptEdits' },
              { label: '绕过权限（bypassPermissions）', value: 'bypassPermissions' },
              { label: '规划模式（plan）', value: 'plan' },
            ]}
          />
        </Form.Item>
      </FieldGroup>

      {/* 心跳 */}
      <FieldGroup>
        <GroupTitle>心跳检测</GroupTitle>
        <Row>
          <Form.Item name="heartbeatEnabled" valuePropName="checked" noStyle>
            <Switch checkedChildren="心跳开启" unCheckedChildren="心跳关闭" />
          </Form.Item>
          <Hint>定期检测子智能体是否存活</Hint>
        </Row>
        {heartbeatEnabled && (
          <Form.Item name="heartbeatInterval" label="心跳间隔（秒）" style={{ marginTop: 8 }}>
            <InputNumber min={5} max={300} step={5} style={{ width: 160 }} placeholder="默认 30 秒" />
          </Form.Item>
        )}
      </FieldGroup>
    </div>
  );
};