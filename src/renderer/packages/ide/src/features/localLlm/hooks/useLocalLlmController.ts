/**
 * 本地 LLM 管理页控制器。
 *
 * 只缓存主进程推送的派生快照与页面请求状态，不持有任何权威运行状态；
 * 订阅生命周期、请求防重、错误归一化与各类管理操作都集中在此。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmDistributionListing,
  type LocalLlmLoadPreset,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi, type LocalLlmApi } from '../apis/localLlmApi';

// 当前主进程窗口最新订阅的代次（快速重挂时防止旧实例退订覆盖新实例）
let activeSubscribeGen = 0;

// 页面可触发的异步动作标识
export type LocalLlmAction =
  | 'selectFolder'
  | 'selectFile'
  | 'clearModule'
  | 'scanModels'
  | 'loadInstance'
  | 'unloadInstance'
  | 'installModule'
  | 'refresh';

// 本地 LLM 控制器对外暴露的状态与操作
export interface LocalLlmController {
  // 最新派生快照；尚未拿到时为 null
  snapshot: LocalLlmSnapshot | null;
  // 首次订阅与快照拉取是否仍在进行
  booting: boolean;
  // 最近一次操作的统一失败提示
  failureMessage: string | null;
  // 当前进行中的动作集合
  pending: ReadonlySet<LocalLlmAction>;
  // 受信分发清单中可安装的模块版本
  installableModules: LocalLlmDistributionListing['modules'];
  // 选择模块文件夹
  selectFolder: () => Promise<void>;
  // 选择模块文件
  selectFile: () => Promise<void>;
  // 清除模块配置
  clearModule: () => Promise<void>;
  // 重新扫描模型目录
  scanModels: () => Promise<void>;
  // 加载指定模型
  loadInstance: (modelId: string, preset: LocalLlmLoadPreset) => Promise<void>;
  // 卸载指定实例
  unloadInstance: (instanceId: string, force?: boolean) => Promise<void>;
  // 下载、安装并激活受信分发清单中的指定模块版本
  installModule: (moduleId: string, moduleVersion: string) => Promise<void>;
  // 主动刷新一次快照
  refresh: () => Promise<void>;
  // 关闭统一失败提示
  dismissFailure: () => void;
}

// 将订阅与操作封装为页面控制器；测试可注入等价的数据访问实现
export function useLocalLlmController(api: LocalLlmApi = localLlmApi): LocalLlmController {
  // 主进程推送的最新派生快照
  const [snapshot, setSnapshot] = useState<LocalLlmSnapshot | null>(null);
  // 首次订阅与快照拉取是否仍在进行
  const [booting, setBooting] = useState(true);
  // 最近一次操作的统一失败提示
  const [failureMessage, setFailureMessage] = useState<string | null>(null);
  // 当前进行中的动作集合，供按钮禁用与 loading 使用
  const [pending, setPending] = useState<ReadonlySet<LocalLlmAction>>(() => new Set());
  // 同步记录进行中的动作，避免同一帧内的重复触发
  const pendingRef = useRef<Set<LocalLlmAction>>(new Set());
  // 可安装的模块版本列表；加载失败时保持为空
  const [installableModules, setInstallableModules] = useState<
    LocalLlmDistributionListing['modules']
  >([]);
  // 固定数据访问实现，避免调用方传入新对象时反复重订阅
  const apiRef = useRef(api);
  apiRef.current = api;

  // 仅接受版本号不倒退的快照，防止旧响应覆盖新推送
  const applySnapshot = useCallback((next: LocalLlmSnapshot) => {
    setSnapshot((prev) => (prev && next.revision < prev.revision ? prev : next));
  }, []);

  // 首次进入页面时读取一次可安装版本列表；列表不存在不阻断页面
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const modules = await apiRef.current.listInstallableModules();
        if (active) {
          setInstallableModules(modules);
        }
      } catch {
        if (active) {
          setInstallableModules([]);
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  // 执行互斥动作：相同动作进行中直接忽略，结束后统一收尾
  const runExclusive = useCallback(
    async (
      action: LocalLlmAction,
      task: () => Promise<LocalLlmSnapshot | null>,
    ): Promise<void> => {
      if (pendingRef.current.has(action)) {
        return;
      }
      pendingRef.current.add(action);
      setPending(new Set(pendingRef.current));
      setFailureMessage(null);
      try {
        const next = await task();
        if (next) {
          applySnapshot(next);
        }
      } catch {
        setFailureMessage(LOCAL_LLM_UNAVAILABLE_MESSAGE);
      } finally {
        pendingRef.current.delete(action);
        setPending(new Set(pendingRef.current));
      }
    },
    [applySnapshot],
  );

  // 组件卸载时，如果订阅仍在建立，则补发一次退订
  useEffect(() => {
    // 订阅代次号：快速重挂时旧代次迟到 resolve 不得发退订冲掉新实例订阅
    const gen = ++activeSubscribeGen;
    // 当前 effect 是否仍有效
    let active = true;
    // 已注册的推送监听移除函数
    let off: (() => void) | null = null;
    // 主进程订阅是否建立成功
    let subscribed = false;
    // 接收推送并交给版本守卫
    const accept = (next: LocalLlmSnapshot) => {
      if (active) {
        setSnapshot((prev) => (prev && next.revision < prev.revision ? prev : next));
      }
    };
    // 建立订阅并主动拉取首帧快照
    const boot = async () => {
      try {
        off = apiRef.current.onSnapshotChanged(accept);
        await apiRef.current.subscribe();
        if (!active) {
          if (gen === activeSubscribeGen) {
            void apiRef.current.unsubscribe().catch(() => undefined);
          }
          return;
        }
        subscribed = true;
        accept(await apiRef.current.requestSnapshot());
      } catch {
        try {
          accept(await apiRef.current.readSnapshot());
        } catch {
          if (active) {
            setFailureMessage(LOCAL_LLM_UNAVAILABLE_MESSAGE);
          }
        }
      } finally {
        if (active) {
          setBooting(false);
        }
      }
    };
    void boot();
    return () => {
      active = false;
      off?.();
      if (subscribed && gen === activeSubscribeGen) {
        void apiRef.current.unsubscribe().catch(() => undefined);
      }
    };
  }, []);

  // 选择文件夹或文件：取消选择时不提交管理路由
  const pickModule = useCallback(
    (kind: 'folder' | 'file'): Promise<void> =>
      runExclusive(kind === 'folder' ? 'selectFolder' : 'selectFile', async () => {
        const selection = await apiRef.current.pickModule(kind);
        if (!selection) {
          return null;
        }
        return apiRef.current.selectModule(selection);
      }),
    [runExclusive],
  );

  // 选择模块文件夹
  const selectFolder = useCallback(() => pickModule('folder'), [pickModule]);
  // 选择模块文件
  const selectFile = useCallback(() => pickModule('file'), [pickModule]);
  // 清除当前模块配置
  const clearModule = useCallback(
    () => runExclusive('clearModule', () => apiRef.current.clearModule()),
    [runExclusive],
  );
  // 强制重新扫描模型目录
  const scanModels = useCallback(
    () => runExclusive('scanModels', () => apiRef.current.scanModels({ force: true })),
    [runExclusive],
  );
  // 按模型 ID 与加载预设请求实例
  const loadInstance = useCallback(
    (modelId: string, preset: LocalLlmLoadPreset) =>
      runExclusive('loadInstance', () => apiRef.current.loadInstance({ modelId, preset })),
    [runExclusive],
  );
  // 卸载实例；默认不强制卸载有活跃请求的实例
  const unloadInstance = useCallback(
    (instanceId: string, force = false) =>
      runExclusive('unloadInstance', () =>
        apiRef.current.unloadInstance({ instanceId, force }),
      ),
    [runExclusive],
  );
  // 下载并列装受信分发清单中的模块版本
  const installModule = useCallback(
    (moduleId: string, moduleVersion: string) =>
      runExclusive('installModule', () =>
        apiRef.current.installModule({ moduleId, moduleVersion }),
      ),
    [runExclusive],
  );
  // 主动读取一次管理快照
  const refresh = useCallback(
    () => runExclusive('refresh', () => apiRef.current.readSnapshot()),
    [runExclusive],
  );
  // 关闭统一失败提示
  const dismissFailure = useCallback(() => setFailureMessage(null), []);

  return useMemo(
    () => ({
      snapshot,
      booting,
      failureMessage,
      pending,
      installableModules,
      selectFolder,
      selectFile,
      clearModule,
      scanModels,
      loadInstance,
      unloadInstance,
      installModule,
      refresh,
      dismissFailure,
    }),
    [
      snapshot,
      booting,
      failureMessage,
      pending,
      installableModules,
      selectFolder,
      selectFile,
      clearModule,
      scanModels,
      loadInstance,
      unloadInstance,
      installModule,
      refresh,
      dismissFailure,
    ],
  );
}
