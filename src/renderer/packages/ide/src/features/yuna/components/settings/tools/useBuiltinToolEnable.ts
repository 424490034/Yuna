// info 按需内置工具启用状态（真实运行态 + 启停开关调用）
import { useCallback, useMemo, useState } from 'react';
import { message } from 'antd';
import {
  useBuiltinMcpSetEnabled,
  useMcpServerList,
} from '../../../apis/builtinTools';
import { GITHUB_BUILTIN_ID } from '../../../hooks/builtinToolCards';

// info 启用开关状态与操作
export interface BuiltinToolEnableState {
  // info GitHub CLI 是否处于真实已连接状态
  githubEnabled: boolean;
  // info 启停请求进行中
  githubToggling: boolean;
  // info 切换 GitHub CLI 启用状态
  toggleGithub: (enabled: boolean) => void;
}

// info 读取 MCP 列表真实运行态并提供启停入口
export function useBuiltinToolEnable(
  t: (key: string) => string,
): BuiltinToolEnableState {
  // info MCP 列表（配置 + 运行时状态）
  const [listRes, refetchList] = useMcpServerList();
  // info 内置 server 启停请求
  const [, setEnabled] = useBuiltinMcpSetEnabled();
  // info 启停请求进行中
  const [toggling, setToggling] = useState(false);

  // info GitHub CLI server 配置（缺失时回退稳定 builtinId）
  const githubServer = useMemo(
    () =>
      listRes.data?.data.servers.find(
        (server) =>
          server.builtinId === GITHUB_BUILTIN_ID || server.name === 'github',
      ),
    [listRes.data],
  );

  // info GitHub CLI serverId
  const githubServerId = githubServer?.id ?? GITHUB_BUILTIN_ID;

  // info GitHub CLI 真实运行态（仅 connected 视为已启用）
  const githubEnabled = listRes.data?.data.runtimes[githubServerId]?.status === 'connected';

  // info 切换启用状态：成功后刷新真实运行态，失败提示且保留原状态
  const toggleGithub = useCallback(
    (enabled: boolean) => {
      setToggling(true);
      setEnabled({ data: { serverId: githubServerId, enabled } })
        .then(() => refetchList())
        .catch(() => {
          message.error(t('settings.builtinTools.saveFailed'));
        })
        .finally(() => {
          setToggling(false);
        });
    },
    [githubServerId, refetchList, setEnabled, t],
  );

  return { githubEnabled, githubToggling: toggling, toggleGithub };
}
