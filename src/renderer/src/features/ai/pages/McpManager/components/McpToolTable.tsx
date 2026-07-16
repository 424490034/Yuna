// info MCP 工具表格组件
// info 展示 Server 的工具列表，支持启用/自动批准开关、按名称/描述搜索、展开行查看 inputSchema
import React, { useCallback, useMemo, useState } from 'react';
import { Table, Switch, Input } from 'antd';
import type { TableColumnsType } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import type { McpTool } from '../../../../../../../main/utils/aiRuntime/mcp/types';

// info 表格容器
const TableWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// info 搜索栏
const SearchBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 320px;
`;

// info 工具名单元格
const ToolNameCell = styled.span`
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
`;

// info 工具描述单元格
const ToolDescCell = styled.span`
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Small};
`;

// info 展开行 JSON 展示
const SchemaPre = styled.pre`
  margin: 0;
  padding: 12px;
  background: ${Color.BackgroundSecondary};
  border-radius: 6px;
  font-family: 'Monaco', 'Menlo', monospace;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextColor};
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
`;

// info 组件 Props
interface McpToolTableProps {
  // info 所属 server ID
  serverId: string;
  // info 工具列表
  tools: McpTool[];
  // info 已禁用工具名列表
  disabledTools: string[];
  // info 已禁用自动批准工具名列表
  disabledAutoApproveTools: string[];
  // info 切换工具启用状态回调
  onToggleDisabled: (toolName: string, disabled: boolean) => void;
  // info 切换工具自动批准状态回调
  onToggleAutoApprove: (toolName: string, disabled: boolean) => void;
}

// info 表格行数据类型
interface ToolRow {
  key: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  enabled: boolean;
  autoApprove: boolean;
}

export const McpToolTable: React.FC<McpToolTableProps> = ({
  serverId,
  tools,
  disabledTools,
  disabledAutoApproveTools,
  onToggleDisabled,
  onToggleAutoApprove,
}) => {
  // info 搜索关键字
  const [keyword, setKeyword] = useState('');

  // info 构造行数据
  const rows = useMemo<ToolRow[]>(() => {
    return tools.map((tool) => {
      // info 启用 = 不在 disabledTools 中
      const enabled = !disabledTools.includes(tool.name);
      // info 自动批准 = 不在 disabledAutoApproveTools 中
      const autoApprove = !disabledAutoApproveTools.includes(tool.name);

      return {
        key: tool.name,
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
        enabled,
        autoApprove,
      };
    });
  }, [tools, disabledTools, disabledAutoApproveTools]);

  // info 按名称/描述过滤
  const filteredRows = useMemo<ToolRow[]>(() => {
    const trimmed = keyword.trim().toLowerCase();
    if (!trimmed) return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(trimmed) ||
        row.description.toLowerCase().includes(trimmed),
    );
  }, [rows, keyword]);

  // info 切换启用
  const handleToggleEnabled = useCallback(
    (toolName: string, checked: boolean) => {
      // info checked=true 表示启用，即 disabled=false
      onToggleDisabled(toolName, !checked);
    },
    [onToggleDisabled],
  );

  // info 切换自动批准
  const handleToggleAutoApprove = useCallback(
    (toolName: string, checked: boolean) => {
      // info checked=true 表示自动批准，即 disabled=false
      onToggleAutoApprove(toolName, !checked);
    },
    [onToggleAutoApprove],
  );

  // info 搜索输入
  const handleSearch = useCallback((value: string) => {
    setKeyword(value);
  }, []);

  // info 表格列定义
  const columns = useMemo<TableColumnsType<ToolRow>>(
    () => [
      {
        title: '工具名',
        dataIndex: 'name',
        key: 'name',
        render: (text: string) => <ToolNameCell>{text}</ToolNameCell>,
      },
      {
        title: '描述',
        dataIndex: 'description',
        key: 'description',
        render: (text: string) =>
          text ? <ToolDescCell>{text}</ToolDescCell> : <ToolDescCell>-</ToolDescCell>,
      },
      {
        title: '启用',
        dataIndex: 'enabled',
        key: 'enabled',
        width: 80,
        render: (_: boolean, record: ToolRow) => (
          <Switch
            size="small"
            checked={record.enabled}
            onChange={(checked) => handleToggleEnabled(record.name, checked)}
          />
        ),
      },
      {
        title: '自动批准',
        dataIndex: 'autoApprove',
        key: 'autoApprove',
        width: 96,
        render: (_: boolean, record: ToolRow) => (
          <Switch
            size="small"
            checked={record.autoApprove}
            onChange={(checked) => handleToggleAutoApprove(record.name, checked)}
          />
        ),
      },
    ],
    [handleToggleEnabled, handleToggleAutoApprove],
  );

  // info 展开行渲染
  const expandedRowRender = useCallback(
    (record: ToolRow) => (
      <SchemaPre>
        {JSON.stringify(record.inputSchema, null, 2)}
      </SchemaPre>
    ),
    [],
  );

  // info serverId 用于标识上下文，避免 lint 警告（保留以便未来多 server 场景）
  void serverId;

  const { Search } = Input;

  return (
    <TableWrapper>
      <SearchBar>
        <Search
          allowClear
          size="small"
          placeholder="搜索工具名或描述"
          value={keyword}
          onChange={(e) => handleSearch(e.target.value)}
          onSearch={handleSearch}
          style={{ width: '100%' }}
        />
      </SearchBar>
      <Table<ToolRow>
        size="small"
        rowKey="key"
        columns={columns}
        dataSource={filteredRows}
        pagination={false}
        expandable={{
          expandedRowRender,
          rowExpandable: (record) => Boolean(record.inputSchema),
        }}
      />
    </TableWrapper>
  );
};
