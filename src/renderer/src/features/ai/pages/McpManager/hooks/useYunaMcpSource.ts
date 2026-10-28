// info yuna MCP 数据源 Hook：列表/状态与基础增删改启停走 mcp:* 通道
// info 混合态：工具/资源/提示词/日志/信任/排序/导入/内置设置/市场仍走宿主旧路由
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CreateMcpServerParams,
  McpServerRuntimeInfo,
  McpServerRuntimeState,
  UpdateMcpServerParams,
} from '../../../../../../../main/utils/aiRuntime/mcp/types';
import {
  toHostRuntime,
  toHostServer,
  toYunaCreatePayload,
  toYunaUpdatePayload,
} from '../utils/mcpShapeAdapter';
import type {
  YunaMcpServerConfig,
  YunaMcpServerStatus,
} from '../utils/mcpShapeAdapter';
import {
  fetchYunaMcpSnapshot,
  invokeYunaMcp,
  resolveYunaShell,
} from '../utils/yunaMcpClient';
import type { McpOperationResult } from '../utils/yunaMcpClient';

// info 复用客户端操作结果类型
export type { McpOperationResult } from '../utils/yunaMcpClient';

// info yuna MCP 数据源 Hook
export const useYunaMcpSource = () => {
  // info 原始 yuna 配置与状态
  const [rawServers, setRawServers] = useState<YunaMcpServerConfig[]>([]);
  const [rawStatuses, setRawStatuses] = useState<YunaMcpServerStatus[]>([]);
  // info 列表加载/失败态
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // info 逐项操作 busy 集合与启停乐观覆盖
  const [busyServerIds, setBusyServerIds] = useState<string[]>([]);
  const [statusOverride, setStatusOverride] = useState<
    Record<string, McpServerRuntimeInfo>
  >({});
  // info 原始配置/乐观覆盖/busy/请求序号 ref
  const rawServersRef = useRef(rawServers);
  rawServersRef.current = rawServers;
  const statusOverrideRef = useRef(statusOverride);
  statusOverrideRef.current = statusOverride;
  const busyRef = useRef<Set<string>>(new Set());
  const seqRef = useRef(0);

  // info 同步 busy 集合到状态
  const syncBusy = useCallback(() => {
    setBusyServerIds(Array.from(busyRef.current));
  }, []);

  // info 拉取列表与状态
  const load = useCallback(async (): Promise<void> => {
    const shell = resolveYunaShell();
    if (!shell) {
      setRawServers([]);
      setRawStatuses([]);
      setLoading(false);
      setError(true);
      return;
    }
    const seq = ++seqRef.current;
    setLoading(true);
    setError(false);
    const snapshot = await fetchYunaMcpSnapshot(shell);
    if (seq !== seqRef.current) return;
    if (!snapshot) {
      setRawServers([]);
      setRawStatuses([]);
      setError(true);
    } else {
      setRawServers(snapshot.servers);
      setRawStatuses(snapshot.statuses);
    }
    setLoading(false);
  }, []);
  // info 首次挂载拉取
  useEffect(() => {
    void load();
  }, [load]);

  // info 宿主配置列表与运行时映射
  const servers = useMemo(() => rawServers.map(toHostServer), [rawServers]);
  const baseRuntimes = useMemo(() => {
    const map: Record<string, McpServerRuntimeInfo> = {};
    for (const status of rawStatuses) map[status.id] = toHostRuntime(status);
    return map;
  }, [rawStatuses]);
  const runtimes = useMemo(
    () => ({ ...baseRuntimes, ...statusOverride }),
    [baseRuntimes, statusOverride],
  );

  // info 开始/结束 busy（重复操作直接拒绝）
  const beginBusy = useCallback(
    (serverId: string): boolean => {
      if (busyRef.current.has(serverId)) return false;
      busyRef.current.add(serverId);
      syncBusy();
      return true;
    },
    [syncBusy],
  );
  const endBusy = useCallback(
    (serverId: string) => {
      busyRef.current.delete(serverId);
      syncBusy();
    },
    [syncBusy],
  );

  // info 新增并刷新列表
  const addServer = useCallback(
    async (params: CreateMcpServerParams): Promise<McpOperationResult> => {
      const result = await invokeYunaMcp(
        'mcp:saveServer',
        toYunaCreatePayload(params),
        '添加失败',
      );
      if (result.ok) await load();
      return result;
    },
    [load],
  );

  // info 更新并保留宿主扩展字段
  const updateServer = useCallback(
    async (
      serverId: string,
      patch: UpdateMcpServerParams,
    ): Promise<McpOperationResult> => {
      const existing = rawServersRef.current.find(
        (server) => server.id === serverId,
      );
      const result = await invokeYunaMcp(
        'mcp:saveServer',
        toYunaUpdatePayload(serverId, patch, existing),
        '更新失败',
      );
      if (result.ok) await load();
      return result;
    },
    [load],
  );

  // info 删除并刷新列表
  const removeServer = useCallback(
    async (serverId: string): Promise<McpOperationResult> => {
      if (!beginBusy(serverId)) return { ok: false, error: '操作进行中' };
      try {
        const result = await invokeYunaMcp(
          'mcp:deleteServer',
          { id: serverId },
          '删除失败',
        );
        if (result.ok) await load();
        return result;
      } finally {
        endBusy(serverId);
      }
    },
    [beginBusy, endBusy, load],
  );

  // info 启停/重启通用执行（乐观状态 + 失败回滚）
  const runToggle = useCallback(
    async (
      serverId: string,
      channel: 'mcp:startServer' | 'mcp:stopServer' | 'mcp:restartServer',
      optimisticStatus: McpServerRuntimeState,
      fallback: string,
    ): Promise<McpOperationResult> => {
      if (!beginBusy(serverId)) return { ok: false, error: '操作进行中' };
      const previousOverride = statusOverrideRef.current[serverId];
      // info 写入乐观状态
      setStatusOverride((prev) => ({
        ...prev,
        [serverId]: {
          ...(previousOverride ?? baseRuntimes[serverId] ?? {}),
          serverId,
          status: optimisticStatus,
        },
      }));
      try {
        const result = await invokeYunaMcp(channel, { id: serverId }, fallback);
        if (result.ok) {
          // info 成功后刷新并清除覆盖
          await load();
          setStatusOverride((prev) => {
            if (!(serverId in prev)) return prev;
            const next = { ...prev };
            delete next[serverId];
            return next;
          });
        } else {
          // info 失败回滚到操作前状态
          setStatusOverride((prev) => {
            const next = { ...prev };
            if (previousOverride) next[serverId] = previousOverride;
            else delete next[serverId];
            return next;
          });
        }
        return result;
      } finally {
        endBusy(serverId);
      }
    },
    [baseRuntimes, beginBusy, endBusy, load],
  );

  // info 启动/停止/重启 server
  const startServer = useCallback(
    (serverId: string) =>
      runToggle(serverId, 'mcp:startServer', 'connecting', '启动失败'),
    [runToggle],
  );
  const stopServer = useCallback(
    (serverId: string) =>
      runToggle(serverId, 'mcp:stopServer', 'disconnected', '停止失败'),
    [runToggle],
  );
  const restartServer = useCallback(
    (serverId: string) =>
      runToggle(serverId, 'mcp:restartServer', 'connecting', '重启失败'),
    [runToggle],
  );

  return {
    servers,
    runtimes,
    loading,
    error,
    busyServerIds,
    refresh: load,
    addServer,
    updateServer,
    removeServer,
    startServer,
    stopServer,
    restartServer,
  };
};
