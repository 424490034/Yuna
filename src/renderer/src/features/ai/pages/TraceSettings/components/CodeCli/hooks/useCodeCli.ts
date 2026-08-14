// info 编码 CLI 状态管理 hook（写队列 + 状态派生模式）
// info 持久层使用 nodeServer 后端 store（per-tool map）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IpcMainKey } from '../../../../../../../consts/ipcRenderer';
import {
  useGetCodeCliConfigs,
  useSaveCodeCliConfigs,
} from '../../../../../../../apis/aiRuntime/codeCli';
import {
  CodeCli,
  CodeCliConfigs,
  CodeCliId,
  CodeCliToolState,
  CliProviderConfig,
} from '../../../../../../../../../shared/types/codeCli';

// info 默认选中的工具
const DEFAULT_TOOL = CodeCli.CLAUDE_CODE;

// info 空工具状态（installStatus 为必填字段，默认未安装）
const EMPTY_TOOL_STATE: CodeCliToolState = {
  providers: {},
  current: null,
  installStatus: 'not-installed',
};

// info 读取工具状态（旧版 '' sentinel 规范化：读时把空串 modelId 归一为 null，写时自愈）
function getToolState(toolId: CodeCliId, configs: CodeCliConfigs): CodeCliToolState {
  const state = configs[toolId] ?? EMPTY_TOOL_STATE;
  const legacyIds = Object.keys(state.providers).filter(
    (id) => (state.providers[id].modelId as string) === '',
  );
  if (legacyIds.length === 0) return state;
  const providers = { ...state.providers };
  for (const id of legacyIds) {
    providers[id] = { ...providers[id], modelId: null };
  }
  return { ...state, providers };
}

/** 编码 CLI 状态管理 hook */
export function useCodeCli() {
  // info 从后端加载配置（per-tool map）
  const [configsRes, fetchConfigs] = useGetCodeCliConfigs();
  const [configs, setConfigs] = useState<CodeCliConfigs>({});

  // info 镜像最新配置到 ref，写队列内读取最新值
  const configsRef = useRef(configs);
  configsRef.current = configs;

  // info 手动刷新配置（安装/升级/卸载后调用，同步后端最新 per-tool 状态）
  const refreshConfigs = useCallback(async () => {
    const res = await fetchConfigs();
    const loaded = res.data?.data;
    if (loaded) {
      setConfigs(loaded);
      configsRef.current = loaded;
    }
  }, [fetchConfigs]);

  // info 写队列串行化，防止并发写相互覆盖（后端 setConfigs 接收全量值而非更新函数）
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [, saveConfigs] = useSaveCodeCliConfigs();

  // info 后端配置加载完成后同步到本地状态
  useEffect(() => {
    const loaded = configsRes.data?.data;
    if (loaded) {
      setConfigs(loaded);
      configsRef.current = loaded;
    }
  }, [configsRes.data]);

  // info 当前选中的 CLI 工具
  const [selectedCliTool, setSelectedCliTool] = useState<CodeCli>(DEFAULT_TOOL);

  // info 切换工具
  const selectTool = useCallback((tool: CodeCli) => {
    setSelectedCliTool(tool);
  }, []);

  // info 当前工具的状态
  const currentToolState = useMemo(
    () => getToolState(selectedCliTool, configs),
    [selectedCliTool, configs],
  );

  // info 当前工具选中的 provider id
  const currentProviderId = currentToolState.current;

  // info 当前 provider 的配置
  const currentProviderConfig = useMemo(
    () => (currentProviderId ? (currentToolState.providers[currentProviderId] ?? null) : null),
    [currentToolState, currentProviderId],
  );

  // info 当前工具选择的终端
  const selectedTerminal = currentToolState.terminal;

  // info 当前工具的工作目录
  const directory = currentToolState.directory;

  // info 当前工具的 provider 配置表
  const providerConfigs = currentToolState.providers;

  // info 函数式更新工具状态（写入队列串行化 + React state 同步 + 后端持久化）
  const patchToolState = useCallback(
    (toolId: CodeCliId, patch: (prev: CodeCliToolState) => CodeCliToolState): Promise<void> => {
      const task = writeQueueRef.current.then(async () => {
        const latest = configsRef.current;
        const prev = getToolState(toolId, latest);
        const next = { ...latest, [toolId]: patch(prev) };
        configsRef.current = next;
        // info 同步 React state，保证写操作后 UI 即时刷新
        setConfigs(next);
        await saveConfigs({ data: next });
      });
      writeQueueRef.current = task.catch(() => {});
      return task;
    },
    [saveConfigs],
  );

  // info 新增/更新 provider 配置（返回 providerId）
  const upsertProviderConfig = useCallback(
    async (
      providerId: string,
      partial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig>,
    ): Promise<string> => {
      const toolId = selectedCliTool as CodeCliId;
      const existing = getToolState(toolId, configsRef.current).providers[providerId];
      const nextConfig = 'config' in partial ? partial.config : existing?.config;
      const next: CliProviderConfig = {
        modelId: partial.modelId,
        ...(nextConfig !== undefined ? { config: nextConfig } : {}),
        ...(partial.sortIndex !== undefined || existing?.sortIndex !== undefined
          ? { sortIndex: partial.sortIndex ?? existing?.sortIndex }
          : {}),
      };
      await patchToolState(toolId, (prev) => ({
        ...prev,
        providers: { ...prev.providers, [providerId]: next },
      }));
      return providerId;
    },
    [patchToolState, selectedCliTool],
  );

  // info 删除 provider 配置（同时清空 current 引用）
  const deleteProviderConfig = useCallback(
    async (providerId: string) => {
      const toolId = selectedCliTool as CodeCliId;
      await patchToolState(toolId, (prev) => {
        const nextProviders = { ...prev.providers };
        delete nextProviders[providerId];
        return {
          ...prev,
          providers: nextProviders,
          current: prev.current === providerId ? null : prev.current,
        };
      });
    },
    [patchToolState, selectedCliTool],
  );

  // info 设置当前 provider
  const setCurrentProvider = useCallback(
    async (providerId: string | null) => {
      const toolId = selectedCliTool as CodeCliId;
      await patchToolState(toolId, (prev) => ({ ...prev, current: providerId }));
    },
    [patchToolState, selectedCliTool],
  );

  // info 拖拽排序 provider（跳过未配置的 provider，无虚拟登录条目）
  const reorderProviders = useCallback(
    async (orderedIds: string[]) => {
      const toolId = selectedCliTool as CodeCliId;
      await patchToolState(toolId, (prev) => {
        const nextProviders = { ...prev.providers };
        for (let i = 0; i < orderedIds.length; i++) {
          const id = orderedIds[i];
          const existing = nextProviders[id];
          if (!existing) continue;
          nextProviders[id] = { ...existing, sortIndex: i };
        }
        return { ...prev, providers: nextProviders };
      });
    },
    [patchToolState, selectedCliTool],
  );

  // info 设置终端
  const setTerminal = useCallback(
    async (terminal: string) => {
      await patchToolState(selectedCliTool as CodeCliId, (prev) => ({ ...prev, terminal }));
    },
    [patchToolState, selectedCliTool],
  );

  // info 设置工作目录
  const setDirectory = useCallback(
    async (directoryValue: string) => {
      await patchToolState(selectedCliTool as CodeCliId, (prev) => ({
        ...prev,
        directory: directoryValue,
      }));
    },
    [patchToolState, selectedCliTool],
  );

  // info 打开系统目录选择器并写入工作目录（走主进程 dialog:open IPC）
  const selectFolder = useCallback(async (): Promise<string | null> => {
    const result = (await window.electron?.ipcRenderer.invokeMessage(IpcMainKey.DialogOpen, [
      {
        title: '选择 CLI 工作目录',
        buttonLabel: '选择目录',
        properties: ['openDirectory', 'createDirectory'],
      },
    ])) as { canceled: boolean; filePaths: string[] } | undefined;
    if (!result?.canceled && result?.filePaths?.length) {
      const folderPath = result.filePaths[0];
      await setDirectory(folderPath);
      return folderPath;
    }
    return null;
  }, [setDirectory]);

  return {
    configs,
    selectedCliTool,
    currentToolState,
    currentProviderId,
    currentProviderConfig,
    providerConfigs,
    directory,
    selectedTerminal,
    upsertProviderConfig,
    deleteProviderConfig,
    setCurrentProvider,
    reorderProviders,
    selectTool,
    setTerminal,
    setDirectory,
    selectFolder,
    refreshConfigs,
  };
}
