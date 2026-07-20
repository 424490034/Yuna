// info Advanced Tab — 环境变量 + 最大轮次
import React from 'react';
import { Form, Input, InputNumber, Button } from 'antd';
import { MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../styles/Color';
import { FontSize } from '../../../../../../styles/FontSize';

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

const EnvVarRow = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
`;

export const AdvancedTab: React.FC = () => {
  return (
    <div>
      {/* 环境变量 */}
      <FieldGroup>
        <GroupTitle>环境变量</GroupTitle>
        <Form.List name="envVars">
          {(fields, { add, remove }) => (
            <div>
              {fields.map(({ key, name, ...rest }) => (
                <EnvVarRow key={key}>
                  <Form.Item {...rest} name={[name, 'key']} noStyle>
                    <Input placeholder="KEY" style={{ width: 140 }} />
                  </Form.Item>
                  <span style={{ color: Color.TextDesc }}>=</span>
                  <Form.Item {...rest} name={[name, 'value']} noStyle>
                    <Input placeholder="VALUE" style={{ width: 200 }} />
                  </Form.Item>
                  <MinusCircleOutlined
                    style={{ color: Color.TextSecondary, cursor: 'pointer' }}
                    onClick={() => remove(name)}
                  />
                </EnvVarRow>
              ))}
              <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />} style={{ marginTop: 4 }}>
                添加环境变量
              </Button>
            </div>
          )}
        </Form.List>
        <Hint>子智能体运行时注入的环境变量，可用于配置 API Key 等</Hint>
      </FieldGroup>

      {/* 最大轮次 */}
      <FieldGroup>
        <GroupTitle>对话限制</GroupTitle>
        <Form.Item name="maxTurns" label="最大对话轮次（选填）">
          <InputNumber min={1} max={999} style={{ width: 160 }} placeholder="不限制" />
        </Form.Item>
        <Hint>限制子智能体单次调用的最大对话轮次，防止无限循环</Hint>
      </FieldGroup>
    </div>
  );
};