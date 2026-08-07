// info MCP 适配 hook — 获取 MCP 服务器列表
// info 使用 useRequest 封装，调用 /mcp/list-servers 接口

import { useEffect, useState } from 'react';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { useRequest } from '../../../../../../../hooks/useRequest';

// info MCP 服务器信息
export interface McpServer {
  id: string;
  name: string;
  description?: string;
  isActive?: boolean;
}

// info 服务器列表响应
// info 与后端 McpListResponse 对齐:axios 响应 → body{ data: { servers, runtimes } }
interface McpListResponse {
  data?: {
    servers?: McpServer[];
    error?: string;
  };
  error?: string;
}

export function useMcpServers(): { mcpServers: McpServer[]; isLoading: boolean } {
  const [res, run] = useRequest<McpListResponse>({
    url: NodeIPCServerUrl.McpListServers,
    method: 'post',
  });
  const [mcpServers, setMcpServers] = useState<McpServer[]>([]);

  useEffect(() => {
    let cancelled = false;
    run().then((axiosRes) => {
      // info 读取真实响应层级:axiosRes.data.data.servers
      if (!cancelled && axiosRes?.data?.data?.servers) {
        setMcpServers(axiosRes.data.data.servers);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { mcpServers, isLoading: res?.loading ?? false };
}