// info 编码 CLI 状态管理 hook（写队列 + 状态派生模式）
// info 持久层使用 nodeServer 后端 store（per-tool map）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IpcMainKey } from '../../../../../consts/ipcRenderer';
import {
  useGetCodeCliConfigs,
  useGetCodeCliConfigsLite,
  useSaveCodeCliConfigs,
} from '../../../../../apis/aiRuntime/codeCli';
import {
  CodeCli,
  CodeCliConfigs,
  CodeCliToolState,
  CliProviderConfig,
} from '../../../../../../../shared/types/codeCli';
import {
  isBuiltinToolId,
  readPinnedTools,
  readToolIdFromUrl,
  togglePinnedTool,
  writePinnedTools,
} from '../utils/pinnedTools';

// info 默认选中的工具
const DEFAULT_TOOL = CodeCli.CLAUDE_CODE;

// info 配置轮询间隔（面板活跃期 5s）
const CONFIG_POLL_MS = 5000;

// info 空工具状态（installStatus 为必填字段，默认未安装）
const EMPTY_TOOL_STATE: CodeCliToolState = {
  providers: {},
  current: null,
  installStatus: 'not-installed',
};

// info 读取工具状态（旧版 '' sentinel 规范化：读时把空串 modelId 归一为 null，写时自愈）
function getToolState(
  toolId: string,
  configs: CodeCliConfigs,
): CodeCliToolState {
  // info CodeCliConfigs 键已放宽 string，直接索引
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

  // info 写队列串行化，防止并发写相互覆盖（后端 setConfigs 接收全量值而非更新函数）
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [, saveConfigs] = useSaveCodeCliConfigs();
  // info 轻量配置快照拉取（面板活跃期轮询用，不走系统探测）
  const [, fetchConfigsLite] = useGetCodeCliConfigsLite();

  // info 手动刷新配置（安装/升级/卸载后调用，同步后端最新 per-tool 状态）
  const refreshConfigs = useCallback(async () => {
    // info 等待写队列排空，避免拉取结果覆盖未落盘写操作
    await writeQueueRef.current;
    const res = await fetchConfigs();
    const loaded = res.data?.data;
    if (loaded) {
      setConfigs(loaded);
      configsRef.current = loaded;
    }
  }, [fetchConfigs]);

  // info 后端配置加载完成后同步到本地状态
  useEffect(() => {
    const loaded = configsRes.data?.data;
    if (loaded) {
      setConfigs(loaded);
      configsRef.current = loaded;
    }
  }, [configsRes.data]);

  // info 面板活跃期轻量轮询：每 5s 同步后端 store 快照，
  // info 收敛安装/升级/卸载状态机、外部 mise 变更与其他窗口改动；面板卸载即停止
  // info 拉取前等待写队列排空，避免未落盘写操作被旧快照覆盖
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      await writeQueueRef.current;
      try {
        const res = await fetchConfigsLite();
        if (!cancelled && res.data?.data) {
          setConfigs(res.data.data);
          configsRef.current = res.data.data;
        }
      } catch {
        // info 轮询失败静默，下次轮询重试
      }
    };
    void refresh();
    const interval = window.setInterval(refresh, CONFIG_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [fetchConfigsLite]);

  // info 深链指定的工具 id（`?tool=<id>`，无则空串）
  const deepLinkToolId = useMemo(() => readToolIdFromUrl(), []);

  // info 当前选中的 CLI 工具（深链命中内置工具时以其为初始选中，否则用默认工具）
  const [selectedCliTool, setSelectedCliTool] = useState<string>(() =>
    isBuiltinToolId(deepLinkToolId) ? deepLinkToolId : DEFAULT_TOOL,
  );

  // info 已固定的工具列表（localStorage 持久化）
  const [pinnedTools, setPinnedTools] = useState<string[]>(() => readPinnedTools());

  // info 深链是否已消费（自定义工具需等配置加载后才能判定，避免重复覆盖用户手动切换）
  const deepLinkConsumedRef = useRef(isBuiltinToolId(deepLinkToolId) || !deepLinkToolId);

  // info 深链指向自定义工具时，配置加载完成后补一次选中
  useEffect(() => {
    if (deepLinkConsumedRef.current || !deepLinkToolId) return;
    if (!configs[deepLinkToolId]) return;
    deepLinkConsumedRef.current = true;
    setSelectedCliTool(deepLinkToolId);
  }, [configs, deepLinkToolId]);

  // info 切换工具
  const selectTool = useCallback((tool: string) => {
    setSelectedCliTool(tool);
  }, []);

  // info 切换固定状态（写入 localStorage）
  const togglePinTool = useCallback((tool: string) => {
    setPinnedTools((prev) => {
      const next = togglePinnedTool(prev, tool);
      writePinnedTools(next);
      return next;
    });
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
    () =>
      currentProviderId
        ? (currentToolState.providers[currentProviderId] ?? null)
        : null,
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
    (
      toolId: string,
      patch: (prev: CodeCliToolState) => CodeCliToolState,
    ): Promise<void> => {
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
      const toolId = selectedCliTool;
      const existing = getToolState(toolId, configsRef.current).providers[
        providerId
      ];
      const nextConfig =
        'config' in partial ? partial.config : existing?.config;
      const next: CliProviderConfig = {
        modelId: partial.modelId,
        ...(nextConfig !== undefined ? { config: nextConfig } : {}),
        ...(partial.sortIndex !== undefined || existing?.sortIndex !== undefined
          ? { sortIndex: partial.sortIndex ?? existing?.sortIndex }
          : {}),
        // info 多模态开关：partial 显式携带则写入，否则保留既有值
        ...('supportsImage' in partial
          ? { supportsImage: partial.supportsImage }
          : existing?.supportsImage !== undefined
            ? { supportsImage: existing.supportsImage }
            : {}),
        // info 1M 上下文开关：partial 显式携带则写入，否则保留既有值
        ...('maxContext' in partial
          ? { maxContext: partial.maxContext }
          : existing?.maxContext !== undefined
            ? { maxContext: existing.maxContext }
            : {}),
        // info 启动参数：partial 显式携带则写入（'' 为显式清空），否则保留既有值
        ...('parameters' in partial
          ? { parameters: partial.parameters }
          : existing?.parameters !== undefined
            ? { parameters: existing.parameters }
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

  // info 设置当前 provider
  const setCurrentProvider = useCallback(
    async (providerId: string | null) => {
      const toolId = selectedCliTool;
      await patchToolState(toolId, (prev) => ({
        ...prev,
        current: providerId,
      }));
    },
    [patchToolState, selectedCliTool],
  );

  // info 拖拽排序 provider（跳过未配置的 provider，无虚拟登录条目）
  const reorderProviders = useCallback(
    async (orderedIds: string[]) => {
      const toolId = selectedCliTool;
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
      await patchToolState(selectedCliTool, (prev) => ({
        ...prev,
        terminal,
      }));
    },
    [patchToolState, selectedCliTool],
  );

  // info 设置工作目录
  const setDirectory = useCallback(
    async (directoryValue: string) => {
      await patchToolState(selectedCliTool, (prev) => ({
        ...prev,
        directory: directoryValue,
      }));
    },
    [patchToolState, selectedCliTool],
  );

  // info 打开系统目录选择器并写入工作目录（走主进程 dialog:open IPC）
  const selectFolder = useCallback(async (): Promise<string | null> => {
    const result = (await window.electron?.ipcRenderer.invokeMessage(
      IpcMainKey.DialogOpen,
      [
        {
          title: '选择 CLI 工作目录',
          buttonLabel: '选择目录',
          properties: ['openDirectory', 'createDirectory'],
        },
      ],
    )) as { canceled: boolean; filePaths: string[] } | undefined;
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
    pinnedTools,
    upsertProviderConfig,
    setCurrentProvider,
    reorderProviders,
    selectTool,
    togglePinTool,
    setTerminal,
    setDirectory,
    selectFolder,
    refreshConfigs,
  };
}
