// info Code CLI 编码工具同步 Hook
// info 封装 Code CLI 的配置获取、保存、安装、移除、终端检测等同步操作

import { useState, useCallback } from 'react';
import { useSyncOperation } from './useSyncOperation';
import { useRetry } from './useRetry';
import type { SyncApiClient, CodeCliConfigData, CodeCliTerminalInfo } from './apiClient';

export function useCodeCliSync(client: SyncApiClient) {
  // info 配置数据
  const [config, setConfig] = useState<CodeCliConfigData>({ tools: [] });
  // info 可用终端列表
  const [terminals, setTerminals] = useState<CodeCliTerminalInfo[]>([]);

  // info 配置操作
  const configOp = useSyncOperation<CodeCliConfigData>();
  // info 安装操作
  const installOp = useSyncOperation<{ ok: boolean }>();
  // info 版本检测操作
  const versionOp = useSyncOperation<{ version: string | null }>();

  // info 加载配置
  const refresh = useCallback(async () => {
    const result = await configOp.execute(async () => {
      const response = await client.getCodeCliConfig();
      const data = response.data;
      setConfig(data);
      return data;
    });
    return result;
  }, [client, configOp]);

  // info 保存配置
  const saveConfig = useCallback(
    async (data: CodeCliConfigData) => {
      const result = await configOp.execute(async () => {
        await client.saveCodeCliConfig(data);
        setConfig(data);
        return data;
      });
      return result;
    },
    [client, configOp],
  );

  // info 安装工具
  const installTool = useCallback(
    async (toolId: string, version?: string) => {
      const result = await installOp.execute(async () => {
        const response = await client.installCodeCliTool(toolId, version);
        // info 更新本地状态
        setConfig((prev) => ({
          tools: prev.tools.map((t) =>
            t.id === toolId
              ? { ...t, status: 'installed' as const, version: version || '1.0.0' }
              : t,
          ),
        }));
        return response.data;
      });
      return result;
    },
    [client, installOp],
  );

  // info 移除工具
  const removeTool = useCallback(
    async (toolId: string) => {
      const result = await installOp.execute(async () => {
        const response = await client.removeCodeCliTool(toolId);
        setConfig((prev) => ({
          tools: prev.tools.map((t) =>
            t.id === toolId
              ? { ...t, status: 'not-installed' as const, version: undefined, path: undefined, parameters: undefined }
              : t,
          ),
        }));
        return response.data;
      });
      return result;
    },
    [client, installOp],
  );

  // info 加载可用终端
  const loadTerminals = useCallback(async () => {
    const result = await configOp.execute(async () => {
      const response = await client.getCodeCliTerminals();
      setTerminals(response.data.terminals);
      return response.data as unknown as CodeCliConfigData;
    });
    return result;
  }, [client, configOp]);

  // info 检测版本
  const checkVersion = useCallback(
    async (toolId: string) => {
      const result = await versionOp.execute(async () => {
        const response = await client.checkCodeCliVersion(toolId);
        return response.data;
      });
      return result;
    },
    [client, versionOp],
  );

  // info 带重试的刷新
  const { executeWithRetry } = useRetry();

  return {
    config,
    tools: config.tools,
    terminals,
    saveConfig,
    installTool,
    removeTool,
    checkVersion,
    loadTerminals,
    refresh,
    retry: executeWithRetry,
    isLoading: configOp.state === 'loading',
    isInstalling: installOp.state === 'loading',
    isChecking: versionOp.state === 'loading',
    error: configOp.error?.message || installOp.error?.message || versionOp.error?.message || null,
  };
}