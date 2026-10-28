// info Tools Tab — 工具黑名单 + MCP 服务网格
import React from 'react';
import { Form, Select, Button } from 'antd';
import { FormInstance } from 'antd/es/form';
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

interface ToolsTabProps {
  form: FormInstance;
  availableTools: { label: string; value: string }[];
  toolsLoading: boolean;
  mcpServerOptions: { label: string; value: string }[];
  mcpLoading: boolean;
}

export const ToolsTab: React.FC<ToolsTabProps> = ({
  form,
  availableTools,
  toolsLoading,
  mcpServerOptions,
  mcpLoading,
}) => {
  return (
    <div>
      {/* 工具黑名单 */}
      <FieldGroup>
        <GroupTitle>工具黑名单</GroupTitle>
        <Form.Item name="disabledTools" label="禁用工具（选填）">
          <Select
            mode="multiple"
            placeholder="选择禁用的工具（空 = 不限制）"
            options={availableTools}
            maxTagCount={8}
            loading={toolsLoading}
          />
        </Form.Item>
        <Hint>
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            onClick={() => {
              const allValues = availableTools.map((o) => o.value);
              const current = (form.getFieldValue('disabledTools') as string[]) || [];
              form.setFieldsValue({ disabledTools: current.length === allValues.length ? [] : allValues });
            }}
          >
            {(form.getFieldValue('disabledTools') as string[])?.length === availableTools.length ? '取消全选' : '全选'}
          </Button>
          — 空 = 不限制工具；yuna 顶层 tools 白名单独立保留，不会被反向转换
        </Hint>
        <Hint data-testid="legacy-available-tools-hint">
          可用工具清单仍走旧 /ai/subagent/available-tools 路由
        </Hint>
      </FieldGroup>

      {/* MCP 服务 */}
      <FieldGroup>
        <GroupTitle>MCP 工具列表</GroupTitle>
        <Form.Item name="mcps" label="MCP 服务器（选填）">
          <Select
            mode="multiple"
            placeholder={mcpServerOptions.length === 0 ? '暂无可选 MCP 服务器，请先添加' : '选择 MCP server'}
            options={mcpServerOptions}
            loading={mcpLoading}
            notFoundContent="暂无 MCP 服务器"
          />
        </Form.Item>
        <Hint>仅开放指定 MCP server 的工具给子智能体</Hint>
      </FieldGroup>
    </div>
  );
};