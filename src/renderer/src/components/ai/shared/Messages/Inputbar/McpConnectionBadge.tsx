// info MCP 连接状态徽章组件
// info 若所有 MCP server(含内置)均已成功连接则不展示
// info 否则展示失败 server 数量,点击可逐个重连

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Tooltip, message } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import {
  useMcpList,
  useMcpRetry,
} from '../../../../../apis/aiRuntime/mcp';

// info 徽章按钮容器 — 使用琥珀色（warning 色系）替代红色，避免警示感过强
const BadgeButton = styled.button`
  background: rgba(250, 173, 20, 0.1);
  border: 1px solid rgba(250, 173, 20, 0.45);
  border-radius: 6px;
  padding: 0 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  font-size: ${FontSize.XSmall};
  color: #d48806;
  white-space: nowrap;
  line-height: 22px;
  transition: all 0.2s;

  &:hover {
    background: rgba(250, 173, 20, 0.2);
  }

  &:active {
    opacity: 0.8;
  }
`;

// info 重连中文本
const LoadingText = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
  margin-left: 4px;
`;

// info 非已连接的状态(中间态 connecting/reconnecting 不计数)
const FAILURE_STATUSES = new Set(['disconnected', 'error', 'crashed']);

// info MCP 连接状态徽章
const McpConnectionBadge: React.FC = () => {
  const [listResult, listRefresh] = useMcpList();
  const [, retryServer] = useMcpRetry();
  const [retrying, setRetrying] = useState(false);
  const retryingRef = useRef(false);
  const mountedRef = useRef(true);

  // info 组件卸载守卫
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // info 提取 servers 与 runtimes(仅需 failedServers)
  const { failedServers } = useMemo(() => {
    const data = listResult?.data?.data as
      | {
          servers: Array<{ id: string; name: string; isBuiltin?: boolean }>;
          runtimes: Record<string, { status: string }>;
        }
      | undefined;
    const s = data?.servers ?? [];
    const r = data?.runtimes ?? {};
    const failed = s.filter((sv) => {
      const status = r[sv.id]?.status;
      return status && FAILURE_STATUSES.has(status);
    });
    return { servers: s, runtimes: r, failedServers: failed };
  }, [listResult]);

  // info 点击重连全部失败 server
  const handleRetry = useCallback(async () => {
    if (retryingRef.current || failedServers.length === 0) {
      return;
    }
    retryingRef.current = true;
    setRetrying(true);

    let successCount = 0;
    let failCount = 0;
    for (const sv of failedServers) {
      if (!mountedRef.current) return; // info 组件已卸载,提前退出
      try {
        await retryServer({ data: { serverId: sv.id } });
        successCount++;
      } catch {
        failCount++;
      }
    }

    if (!mountedRef.current) return;
    retryingRef.current = false;
    setRetrying(false);
    listRefresh();

    if (failCount === 0) {
      message.success(`已重连 ${successCount} 个 MCP server`);
    } else {
      message.warning(`重连完成: ${successCount} 成功, ${failCount} 失败`);
    }
  }, [failedServers, retryServer, listRefresh]);

  // info 全部已连接则不展示
  if (failedServers.length === 0 && !retrying) {
    return null;
  }

  const tooltipContent = retrying
    ? `正在重连 ${failedServers.length} 个 MCP server...`
    : `MCP server 异常 (${failedServers.length}):\n${failedServers.map((sv) => `  ${sv.name}`).join('\n')}\n点击重连全部`;

  return (
    <Tooltip title={tooltipContent}>
      <BadgeButton onClick={handleRetry} disabled={retrying}>
        <span>MCP</span>
        <span style={{ fontWeight: 700 }}>{failedServers.length}</span>
        {retrying && <LoadingText>重连中...</LoadingText>}
      </BadgeButton>
    </Tooltip>
  );
};

export default McpConnectionBadge;

