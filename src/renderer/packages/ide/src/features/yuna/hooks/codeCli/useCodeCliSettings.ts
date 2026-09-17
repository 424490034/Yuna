// info 编码 CLI 配置存储 hook（写队列 + 状态派生模式）
// info 持久层使用 nodeServer 后端 store（per-tool map）；仅保留配置存储与轮询副作用，
// info 工具选中态/派生视图由上层业务 hook 自行组合
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useGetCodeCliConfigs,
  useGetCodeCliConfigsLite,
  useSaveCodeCliConfigs,
} from '../../apis/codeCli';
import type { CodeCliConfigs, CodeCliToolState } from '../../../../../../../../shared/types/codeCli';

// info 配置轮询间隔（面板活跃期 5s，与 DSH/网关轮询模式一致）
const CONFIG_POLL_MS = 5000;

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

/** 编码 CLI 配置存储 hook（写队列串行化 + 5s lite 轮询） */
export function useCodeCliSettings() {
  // info 从后端加载配置（per-tool map）
  const [configsRes, fetchConfigs] = useGetCodeCliConfigs();
  // info 本地配置状态
  const [configs, setConfigs] = useState<CodeCliConfigs>({});

  // info 镜像最新配置到 ref，写队列内读取最新值
  const configsRef = useRef(configs);
  configsRef.current = configs;

  // info 写队列串行化，防止并发写相互覆盖（后端 setConfigs 接收全量值而非更新函数）
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  // info 保存句柄（队列任务内调用，全量落盘）
  const [, saveConfigs] = useSaveCodeCliConfigs();
  // info 轻量配置快照拉取（面板活跃期轮询用，不走系统探测）
  const [, fetchConfigsLite] = useGetCodeCliConfigsLite();

  /** 手动刷新配置（等待写队列排空后拉全量，同步后端最新 per-tool 状态） */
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

  // info 面板活跃期轻量轮询：每 5s 同步后端 store 快照（与 DSH/网关轮询模式一致），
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
