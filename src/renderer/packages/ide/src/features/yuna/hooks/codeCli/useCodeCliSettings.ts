// info 编码 CLI 配置存储 hook（写队列 + 状态派生模式）
// info 持久层使用 nodeServer 后端 store（per-tool map）；保留配置存储与事件驱动刷新副作用，
// info 工具选中态/派生视图由上层业务 hook 自行组合
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useGetCodeCliConfigsFull,
  useGetCodeCliConfigsLite,
  useSaveCodeCliConfigs,
} from '../../apis/codeCli';
import type { CodeCliConfigs, CodeCliToolState } from '../../../../../../../../shared/types/codeCli';
import { IpcMainKey } from '../../../../../../../../main/consts';
import { useEventDrivenRefresh } from '../useEventDrivenRefresh';
import { deepEqualJson } from './store/codeCliStable';

// info 兜底轮询间隔：安装/升级事件到达即时刷新，轮询仅兜底丢事件
const CONFIG_FALLBACK_MS = 30000;

// info 进入面板后延迟全量刷新的窗口（先出轻量数据，再后台补系统安装探测，避免首屏阻塞）
const INITIAL_FULL_REFRESH_DELAY_MS = 1000;

// info 订阅二进制工具变更与窗口聚焦（配置可能被安装器或其它窗口改写）
const subscribeConfigSources = (onChange: () => void): (() => void) => {
  const unsubscribeBinary = window.electron?.ipcRenderer.on(
    IpcMainKey.BinaryToolChanged,
    () => onChange(),
  );
  const onFocus = (): void => onChange();
  window.addEventListener('focus', onFocus);
  return () => {
    unsubscribeBinary?.();
    window.removeEventListener('focus', onFocus);
  };
};

// info 空工具状态（installStatus 为必填字段，默认未安装）
const EMPTY_TOOL_STATE: CodeCliToolState = {
  providers: {},
  current: null,
  installStatus: 'not-installed',
};

// info 读取工具状态（legacy '' sentinel 规范化：读时把空串 modelId 归一为 null，写时自愈）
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

/** 编码 CLI 配置存储 hook（写队列串行化 + 事件驱动 lite 刷新 + 30s 兜底轮询） */
export function useCodeCliSettings() {
  // info 全量配置获取（手动：含系统探测/回填，供进入面板后延迟刷新，避免首屏阻塞）
  const [, fetchConfigs] = useGetCodeCliConfigsFull();
  // info 本地配置状态
  const [configs, setConfigs] = useState<CodeCliConfigs>({});

  // info 镜像最新配置到 ref，写队列内读取最新值
  const configsRef = useRef(configs);
  configsRef.current = configs;

  // info 写队列串行化，防止并发写相互覆盖（后端 setConfigs 接收全量值而非更新函数）
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  // info 保存句柄（队列任务内调用，全量落盘）
  const [, saveConfigs] = useSaveCodeCliConfigs();
  // info 轻量配置快照拉取（事件驱动刷新用，不走系统探测）
  const [, fetchConfigsLite] = useGetCodeCliConfigsLite();

  /** 拉取一次轻量配置快照（等待写队列排空，避免旧快照覆盖未落盘写操作） */
  const refreshLite = useCallback(async (): Promise<void> => {
    await writeQueueRef.current;
    try {
      const res = await fetchConfigsLite();
      const loaded = res.data?.data;
      // info 同值跳过：轮询快照与本地一致时不触发重渲染
      if (loaded && !deepEqualJson(loaded, configsRef.current)) {
        setConfigs(loaded);
        configsRef.current = loaded;
      }
    } catch {
      // info 拉取失败静默，等待下一次事件或兜底轮询
    }
  }, [fetchConfigsLite]);

  /** 二进制工具变更 / 窗口聚焦即时刷新 + 30s 兜底轮询 */
  useEventDrivenRefresh({
    enabled: true,
    fallbackMs: CONFIG_FALLBACK_MS,
    sourceKey: 'codeCli',
    refresh: refreshLite,
    subscribe: subscribeConfigSources,
  });

  /** 手动刷新配置（等待写队列排空后拉全量，同步后端最新 per-tool 状态） */
  const refreshConfigs = useCallback(async () => {
    // info 等待写队列排空，避免拉取结果覆盖未落盘写操作
    await writeQueueRef.current;
    const res = await fetchConfigs();
    const loaded = res.data?.data;
    // info 同值跳过：全量配置与本地一致时不触发重渲染
    if (loaded && !deepEqualJson(loaded, configsRef.current)) {
      setConfigs(loaded);
      configsRef.current = loaded;
    }
  }, [fetchConfigs]);

  // info 首次挂载延迟触发一次全量刷新：后台补系统安装探测，不阻塞首屏
  const refreshConfigsRef = useRef(refreshConfigs);
  refreshConfigsRef.current = refreshConfigs;
  useEffect(() => {
    // info 仅执行一次；卸载时清理定时器
    const timer = window.setTimeout(() => {
      void refreshConfigsRef.current().catch(() => undefined);
    }, INITIAL_FULL_REFRESH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  /** 写入单工具配置（函数式 patch 入队串行保存，返回任务 Promise 供调用方等待/兜错） */
  const writeConfig = useCallback(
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
      // info 队列尾部吞错续链，保证单次写失败不阻塞后续写任务
      writeQueueRef.current = task.catch(() => {});
      return task;
    },
    [saveConfigs],
  );

  /** 清除单工具配置（写空工具态并落盘） */
  const clearConfig = useCallback(
    (toolId: string): Promise<void> =>
      writeConfig(toolId, () => EMPTY_TOOL_STATE),
    [writeConfig],
  );

  return { configs, refreshConfigs, writeConfig, clearConfig };
}
