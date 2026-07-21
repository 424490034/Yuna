// info MCP Server 详情抽屉
// info 展示连接状态、工具列表、资源列表、提示模板、运行日志、描述信息
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Tag, Empty, Button, Tabs, Descriptions, Card, Typography, message } from 'antd';
import {
  ToolOutlined,
  FileOutlined,
  ThunderboltOutlined,
  FileSearchOutlined,
  ReloadOutlined,
  ReadOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Drawer } from '../../../../../components/Drawer';
import { Markdown } from '../../../../../components/ai/shared/Messages/Markdown/Markdown';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useMcpListTools,
  useMcpListResources,
  useMcpListPrompts,
  useMcpGetServerLogs,
  useMcpUpdateServer,
  useMcpGetDescription,
} from '../../../../../apis/aiRuntime/mcp';
import type { McpServerConfig, McpServerRuntimeInfo } from '../../../../../../../main/utils/aiRuntime/mcp/types';
import { McpToolTable } from './McpToolTable';

// info 容器
const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 资源/提示模板卡片项
const CardItem = styled.div`
  padding: 8px 0;
  border-bottom: 1px solid ${Color.BorderColorTwo};

  &:last-child {
    border-bottom: none;
  }
`;

const CardItemName = styled(Typography.Text)`
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
  margin-bottom: 2px;
`;

const CardItemDesc = styled(Typography.Text)`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
  display: block;
`;

// info 日志行
const LogLine = styled.div`
  font-family: 'Monaco', 'Menlo', monospace;
  font-size: 11px;
  padding: 4px 0;
  border-bottom: 1px solid ${Color.BorderColorTwo};
  display: flex;
  gap: 8px;
`;

const LogTime = styled.span`
  color: ${Color.TextDesc};
  white-space: nowrap;
`;

const LogLevel = styled.span<{ $level: string }>`
  color: ${(p) =>
    p.$level === 'error' ? Color.Error : p.$level === 'warn' ? Color.Warning : Color.Success};
  font-weight: ${FontWeight.Medium};
  width: 40px;
`;

const LogMsg = styled.span`
  color: ${Color.TextColor};
  flex: 1;
`;

// info Props(tools 由内部通过 IPC 获取,不再从 props 传入)
interface McpServerDetailDrawerProps {
  server: McpServerConfig | null;
  runtime: McpServerRuntimeInfo | null;
  open: boolean;
  onClose: () => void;
}

// info 格式化时间
function fmt(t?: number): string {
  if (!t) return '--';
  const d = new Date(t);
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
}

export const McpServerDetailDrawer: React.FC<McpServerDetailDrawerProps> = ({
  server,
  runtime,
  open,
  onClose,
}) => {
  const [listToolsResult, listToolsFetch] = useMcpListTools();
  const [listResourcesResult, listResourcesFetch] = useMcpListResources();
  const [listPromptsResult, listPromptsFetch] = useMcpListPrompts();
  const [getServerLogsResult, getServerLogsFetch] = useMcpGetServerLogs();
  const [getDescriptionResult, getDescriptionFetch] = useMcpGetDescription();
  // info 更新 server 配置(用于工具开关持久化)
  const [, updateServer] = useMcpUpdateServer();
  const [activeTab, setActiveTab] = useState('tools');

  const serverId = server?.id;

  // info 从 server 配置中提取 npm 包名（用于获取描述）
  const npmPackageName = useMemo(() => {
    // info 如果 command 是 npx/bunx，args 中包含包名
    const cmd = server?.command?.toLowerCase();
    if (cmd === 'npx' || cmd === 'bunx') {
      const args = server?.args ?? [];
      // info 跳过 -y, --yes, -p, --package 等选项后的参数
      let skipNext = false;
      for (const arg of args) {
        if (skipNext) { skipNext = false; continue; }
        if (arg === '-y' || arg === '--yes') continue;
        if (arg === '-p' || arg === '--package') { skipNext = true; continue; }
        // info 跳过以 - 开头的选项
        if (arg.startsWith('-')) continue;
        // info 第一个非选项参数即为包名
        return arg;
      }
    }
    // info 对于内置 server，使用 builtinId 作为搜索键
    if (server?.builtinId) {
      return server.builtinId;
    }
    return '';
  }, [server]);

  // info 加载数据
  const loadData = useCallback(() => {
    if (!serverId) return;
    listToolsFetch({ data: { serverId } });
    listResourcesFetch({ data: { serverId } });
    listPromptsFetch({ data: { serverId } });
    getServerLogsFetch({ data: { serverId } });
  }, [serverId, listToolsFetch, listResourcesFetch, listPromptsFetch, getServerLogsFetch]);

  // info 加载描述信息（仅在 Description Tab 激活时）
  const loadDescription = useCallback(() => {
    if (!npmPackageName) return;
    getDescriptionFetch({ data: { packageName: npmPackageName } });
  }, [npmPackageName, getDescriptionFetch]);

  useEffect(() => {
    if (open && serverId) loadData();
  }, [open, serverId, loadData]);

  // info 当切换到 Description Tab 时加载描述
  useEffect(() => {
    if (activeTab === 'description' && npmPackageName) {
      loadDescription();
    }
  }, [activeTab, npmPackageName, loadDescription]);

  // info 从 IPC 获取工具/资源/提示/日志
  const tools = listToolsResult?.data?.data?.tools || [];
  const resources = listResourcesResult?.data?.data?.resources || [];
  const prompts = listPromptsResult?.data?.data?.prompts || [];
  const logs = getServerLogsResult?.data?.data?.logs || [];
  // info 描述信息
  const description = getDescriptionResult?.data?.data?.description || '';
  const descriptionLoading = getDescriptionResult?.loading ?? false;

  // info 从 server 配置读取工具开关状态
  const disabledTools = useMemo(() => server?.disabledTools ?? [], [server?.disabledTools]);
  const disabledAutoApproveTools = useMemo(() => server?.disabledAutoApproveTools ?? [], [server?.disabledAutoApproveTools]);

  // info 切换工具启用状态
  const handleToggleDisabled = useCallback(
    async (toolName: string, disabled: boolean) => {
      if (!serverId || !server) return;
      // info 计算新的禁用列表
      const nextDisabled = disabled
        ? Array.from(new Set([...disabledTools, toolName]))
        : disabledTools.filter((n) => n !== toolName);
      try {
        await updateServer({
          data: { serverId, patch: { disabledTools: nextDisabled } },
        });
      } catch (err) {
        message.error(
          `更新工具状态失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    [serverId, server, disabledTools, updateServer],
  );

  // info 切换工具自动批准状态
  const handleToggleAutoApprove = useCallback(
    async (toolName: string, disabled: boolean) => {
      if (!serverId || !server) return;
      // info 计算新的禁用列表
      const nextDisabled = disabled
        ? Array.from(new Set([...disabledAutoApproveTools, toolName]))
        : disabledAutoApproveTools.filter((n) => n !== toolName);
      try {
        await updateServer({
          data: { serverId, patch: { disabledAutoApproveTools: nextDisabled } },
        });
      } catch (err) {
        message.error(
          `更新自动批准状态失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
    [serverId, server, disabledAutoApproveTools, updateServer],
  );

  // info 工具 Tab 内容
  const renderToolsTab = () => {
    if (tools.length === 0) {
      return <Empty description="无工具" />;
    }
    return (
      <McpToolTable
        serverId={serverId ?? ''}
        tools={tools}
        disabledTools={disabledTools}
        disabledAutoApproveTools={disabledAutoApproveTools}
        onToggleDisabled={handleToggleDisabled}
        onToggleAutoApprove={handleToggleAutoApprove}
      />
    );
  };

  // info 渲染资源/提示模板列表项
  const renderResourceOrPrompt = (items: Array<{ uri?: string; name: string; description?: string; mimeType?: string; arguments?: Array<{ name: string }> }>, isPrompt = false) => {
    return (
      <Card size="small" style={{ background: 'transparent' }}>
        {items.map((item) => (
          <CardItem key={isPrompt ? item.name : item.uri || item.name}>
            <CardItemName strong>{item.name}</CardItemName>
            {item.description && <CardItemDesc type="secondary">{item.description}</CardItemDesc>}
            <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {!isPrompt && item.mimeType && (
                <Tag style={{ fontSize: 10, margin: 0 }}>{item.mimeType}</Tag>
              )}
              {isPrompt && item.arguments && item.arguments.length > 0 && (
                item.arguments.map((a) => (
                  <Tag key={a.name} style={{ fontSize: 10, margin: 0 }}>{a.name}</Tag>
                ))
              )}
            </div>
          </CardItem>
        ))}
      </Card>
    );
  };

  const tabItems = [
    {
      key: 'tools',
      label: (
        <span><ToolOutlined /> 工具 ({tools.length})</span>
      ),
      children: renderToolsTab(),
    },
    {
      key: 'resources',
      label: (
        <span><FileSearchOutlined /> 资源 ({resources.length})</span>
      ),
      children: resources.length === 0 ? (
        <Empty description="无资源" />
      ) : (
        renderResourceOrPrompt(resources as Array<{ uri?: string; name: string; description?: string; mimeType?: string }>)
      ),
    },
    {
      key: 'prompts',
      label: (
        <span><ThunderboltOutlined /> 提示模板 ({prompts.length})</span>
      ),
      children: prompts.length === 0 ? (
        <Empty description="无提示模板" />
      ) : (
        renderResourceOrPrompt(prompts as Array<{ name: string; description?: string; arguments?: Array<{ name: string }> }>, true)
      ),
    },
    {
      key: 'logs',
      label: (
        <span><FileOutlined /> 日志 ({logs.length})</span>
      ),
      children: logs.length === 0 ? (
        <Empty description="无日志" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {logs.map((entry: { timestamp?: number; level?: string; message?: string }, i: number) => (
            <LogLine key={i}>
              <LogTime>{fmt(entry.timestamp)}</LogTime>
              <LogLevel $level={entry.level || 'info'}>
                {(entry.level || 'info').toUpperCase().slice(0, 4)}
              </LogLevel>
              <LogMsg>{entry.message}</LogMsg>
            </LogLine>
          ))}
        </div>
      ),
    },
    ...(npmPackageName
      ? [
          {
            key: 'description',
            label: (
              <span><ReadOutlined /> 描述</span>
            ),
            children: descriptionLoading ? (
              <Typography.Text type="secondary">加载中...</Typography.Text>
            ) : description ? (
              <Markdown content={description} />
            ) : (
              <Empty description="暂无描述" />
            ),
          },
        ]
      : []),
  ];

  return (
    <Drawer
      title={server ? server.name : 'Server 详情'}
      open={open}
      onClose={onClose}
      width={560}
      extra={
        <Button size="small" icon={<ReloadOutlined />} onClick={loadData}>
          刷新
        </Button>
      }
    >
      <Wrapper>
        {/* info 使用 Descriptions 展示 Server 基本信息 */}
        {server && (
          <Descriptions
            size="small"
            column={1}
            bordered
            style={{ marginBottom: 0 }}
          >
            <Descriptions.Item label="传输类型">
              <Tag>{server.transport}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="地址">
              <Typography.Text copyable style={{ fontSize: FontSize.Small }}>
                {server.command || server.baseUrl || server.builtinId || '--'}
              </Typography.Text>
            </Descriptions.Item>
            {server.args && server.args.length > 0 && (
              <Descriptions.Item label="参数">
                <Typography.Text style={{ fontSize: FontSize.Small }}>
                  {server.args.join(' ')}
                </Typography.Text>
              </Descriptions.Item>
            )}
            {runtime?.version && (
              <Descriptions.Item label="版本">
                <Tag color="blue">v{runtime.version}</Tag>
              </Descriptions.Item>
            )}
            {runtime?.status && (
              <Descriptions.Item label="状态">
                <Tag color={runtime.status === 'connected' ? 'success' : runtime.status === 'error' ? 'error' : 'default'}>
                  {runtime.status}
                </Tag>
              </Descriptions.Item>
            )}
            {runtime?.toolCount !== undefined && (
              <Descriptions.Item label="工具数">
                {runtime.toolCount}
              </Descriptions.Item>
            )}
          </Descriptions>
        )}
        {/* info 运行时错误 */}
        {runtime && runtime.error && (
          <Typography.Text type="danger" style={{ fontSize: FontSize.Small }}>
            {runtime.error}
          </Typography.Text>
        )}
        {/* info Tab 切换 */}
        <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />
      </Wrapper>
    </Drawer>
  );
};