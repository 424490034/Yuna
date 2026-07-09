// info MCP Server 详情抽屉
// info 展示连接状态、工具列表、资源列表、提示模板、运行日志
import React, { useCallback, useEffect, useState } from 'react';
import { Tag, Empty, Button, Tabs } from 'antd';
import {
  ToolOutlined,
  FileOutlined,
  ThunderboltOutlined,
  FileSearchOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Drawer } from '../../../../../components/Drawer';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import {
  useMcpListTools,
  useMcpListResources,
  useMcpListPrompts,
  useMcpGetServerLogs,
} from '../../../../../apis/aiRuntime/mcp';
import type { McpServerConfig, McpServerRuntimeInfo } from '../../../../../../../main/utils/aiRuntime/mcp/types';

// info 容器
const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// info 信息行
const InfoRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${FontSize.Medium};
  color: ${Color.TextColor};
`;

// info 工具项
const ToolItem = styled.div`
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid ${Color.BorderColorTwo};
  background: ${Color.BackgroundPrimary};
  transition: all 0.2s;

  &:hover {
    border-color: ${Color.Primary};
  }
`;

const ToolName = styled.div`
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextColor};
  font-size: ${FontSize.Medium};
  margin-bottom: 4px;
`;

const ToolDesc = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextSecondary};
`;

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
  const [activeTab, setActiveTab] = useState('tools');

  const serverId = server?.id;

  // info 加载数据
  const loadData = useCallback(() => {
    if (!serverId) return;
    listToolsFetch({ data: { serverId } });
    listResourcesFetch({ data: { serverId } });
    listPromptsFetch({ data: { serverId } });
    getServerLogsFetch({ data: { serverId } });
  }, [serverId, listToolsFetch, listResourcesFetch, listPromptsFetch, getServerLogsFetch]);

  useEffect(() => {
    if (open && serverId) loadData();
  }, [open, serverId, loadData]);

  // info 从 IPC 获取工具/资源/提示/日志
  const tools = listToolsResult?.data?.data?.tools || [];
  const resources = listResourcesResult?.data?.data?.resources || [];
  const prompts = listPromptsResult?.data?.data?.prompts || [];
  const logs = getServerLogsResult?.data?.data?.logs || [];

  const tabItems = [
    {
      key: 'tools',
      label: (
        <span><ToolOutlined /> 工具 ({tools.length})</span>
      ),
      children: tools.length === 0 ? (
        <Empty description="无工具" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {tools.map((t) => (
            <ToolItem key={t.name}>
              <ToolName>{t.name}</ToolName>
              {t.description && <ToolDesc>{t.description}</ToolDesc>}
            </ToolItem>
          ))}
        </div>
      ),
    },
    {
      key: 'resources',
      label: (
        <span><FileSearchOutlined /> 资源 ({resources.length})</span>
      ),
      children: resources.length === 0 ? (
        <Empty description="无资源" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {resources.map((r: { uri: string; name?: string; description?: string; mimeType?: string }) => (
            <ToolItem key={r.uri}>
              <ToolName>{r.name || r.uri}</ToolName>
              {r.description && <ToolDesc>{r.description}</ToolDesc>}
              <Tag style={{ marginTop: 4, fontSize: 10 }}>{r.mimeType || 'unknown'}</Tag>
            </ToolItem>
          ))}
        </div>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {prompts.map((p: { name: string; description?: string; arguments?: Array<{ name: string }> }) => (
            <ToolItem key={p.name}>
              <ToolName>{p.name}</ToolName>
              {p.description && <ToolDesc>{p.description}</ToolDesc>}
              {p.arguments && p.arguments.length > 0 && (
                <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {p.arguments.map((a) => (
                    <Tag key={a.name} style={{ fontSize: 10 }}>{a.name}</Tag>
                  ))}
                </div>
              )}
            </ToolItem>
          ))}
        </div>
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
  ];

  return (
    <Drawer
      title={server ? server.name : 'Server 详情'}
      open={open}
      onClose={onClose}
      width={520}
      extra={
        <Button size="small" icon={<ReloadOutlined />} onClick={loadData}>
          刷新
        </Button>
      }
    >
      <Wrapper>
        {server && (
          <InfoRow>
            <Tag>{server.transport}</Tag>
            <span>{server.command || server.baseUrl}</span>
          </InfoRow>
        )}
        {runtime && runtime.error && (
          <div style={{ color: Color.Error, fontSize: FontSize.Small }}>{runtime.error}</div>
        )}
        <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />
      </Wrapper>
    </Drawer>
  );
};
