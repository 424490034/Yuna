// info Prompt Tab — 系统提示词/何时调用/记忆配置（含 lastMessages）
import React from 'react';
import { Form, Input, Switch, InputNumber } from 'antd';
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

const Hint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

export const PromptTab: React.FC = () => {
  return (
    <div>
      {/* 系统提示词 */}
      <FieldGroup>
        <GroupTitle>提示词配置</GroupTitle>
        <Form.Item
          name="systemPrompt"
          label="系统提示词（选填）"
          rules={[{ max: 10000, message: '不超过 10000 字符' }]}
        >
          <TextArea rows={6} placeholder="定义角色、语气、工作流程、工具偏好及规则规范" />
        </Form.Item>

        <Form.Item
          name="whenToCall"
          label="何时调用"
          rules={[{ required: true, message: '请描述调用场景' }, { max: 5000, message: '不超过 5000 字符' }]}
        >
          <TextArea rows={3} placeholder="描述其他智能体调用本子智能体的合适场景和时机" />
        </Form.Item>
      </FieldGroup>

      {/* 记忆配置 */}
      <FieldGroup>
        <GroupTitle>记忆配置（Mastra Memory）</GroupTitle>
        <Form.Item name="workingMemory" valuePropName="checked" noStyle>
          <Switch checkedChildren="工作记忆" unCheckedChildren="关闭" defaultChecked />
        </Form.Item>
        <Hint style={{ marginLeft: 8 }}>跨会话持久化用户偏好/目标</Hint>

        <div style={{ marginTop: 8 }}>
          <Form.Item name="observationalMemory" valuePropName="checked" noStyle>
            <Switch checkedChildren="观察记忆" unCheckedChildren="关闭" defaultChecked />
          </Form.Item>
          <Hint style={{ marginLeft: 8 }}>自动压缩长对话历史</Hint>
        </div>

        <div style={{ marginTop: 8 }}>
          <Form.Item name="semanticRecall" valuePropName="checked" noStyle>
            <Switch checkedChildren="语义召回" unCheckedChildren="关闭" />
          </Form.Item>
          <Hint style={{ marginLeft: 8 }}>按语义召回相关历史记录</Hint>
        </div>

        <div style={{ marginTop: 8 }}>
          <Form.Item name="lastMessages" label="保留最近消息数（选填，默认 50）">
            <InputNumber min={1} max={500} step={10} style={{ width: 160 }} placeholder="默认 50" />
          </Form.Item>
        </div>
      </FieldGroup>
    </div>
  );
};