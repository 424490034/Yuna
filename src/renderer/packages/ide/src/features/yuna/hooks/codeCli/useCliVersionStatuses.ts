// info 编码 CLI 工具版本状态聚合 hook
// info 差异：installed/current 从后端 store configs 派生（installStatus/version），latest 调 getLatestVersion（npm view）
import { useEffect, useMemo, useRef, useState } from 'react';
import { gt as semverGt, valid as semverValid } from 'semver';
import { useGetLatestCodeCliVersion } from '../../apis/codeCli';
import { useToolSnapshots } from '../../apis/binary';
import { IpcMainKey } from '../../../../../../../../main/consts';
import type { CodeCliConfigs } from '../../../../../../../../shared/types/codeCli';
import type {
  BinaryApplication,
  BinaryToolChangeEvent,
} from '../../../../../../../../shared/types/binary';
import type { VersionStatus } from './types';
import { deepEqualJson } from './store/codeCliStable';

/** 版本比较：合法 semver 用 gt 判定，非法版本退化为字符串不等 */
function isNewerVersion(latest: string, current: string): boolean {
  const latestClean = semverValid(latest);
  const currentClean = semverValid(current);
  if (latestClean && currentClean) return semverGt(latestClean, currentClean);
  return latest !== current;
}

/** 编码 CLI 工具版本状态聚合 hook */
export function useCliVersionStatuses(
  toolIds: readonly string[],
  configs: CodeCliConfigs,
  opts?: { refreshSignal?: number },
): Record<string, VersionStatus> {
  // info 外部强刷信号（展开面板时递增，绕过 fetchedRef 重拉已安装工具 latest）
  const refreshSignal = opts?.refreshSignal ?? 0;
  // info npm 最新版本缓存（已拉取过的工具不再重复请求）
  const [latestMap, setLatestMap] = useState<Record<string, string | null>>({});
  // info 已拉取最新版本的工具有序集合
  const fetchedRef = useRef<Set<string>>(new Set());
  const [, getLatest] = useGetLatestCodeCliVersion();
  // info getLatest/toolIds 以 ref 持有：axios-hooks 每次渲染返回新函数、数组常量引用不稳定，
  // info 直接放入依赖会导致 effect 反复清理重启，这里仅按稳定标识驱动
  const getLatestRef = useRef(getLatest);
  getLatestRef.current = getLatest;
  const toolIdsRef = useRef(toolIds);
  toolIdsRef.current = toolIds;
  // info configs 镜像 ref：强刷 effect 内读取最新安装状态，避免 effect 依赖 configs 反复重启
  const configsRef = useRef(configs);
  configsRef.current = configs;
  const toolKey = toolIds.join('|');

  // info 对已安装工具拉取 npm 最新版本（一次性，失败静默保留 null）
  useEffect(() => {
    let cancelled = false;
    const pending = toolIdsRef.current.filter(
      (id) => configs[id]?.installStatus === 'installed' && !fetchedRef.current.has(id),
    );
    if (pending.length === 0) return;
    (async () => {
      for (const toolId of pending) {
        fetchedRef.current.add(toolId);
        try {
          const res = await getLatestRef.current({ data: { toolId } });
          // info 请求被取消（新请求取代旧请求/组件卸载）时 fetch 可能返回 undefined，此处兜底为 null
          // info 值在 setState 之外计算，避免在 React 渲染阶段读取 res.data 抛错
          const version = res?.data?.data?.version ?? null;
          if (!cancelled) {
            setLatestMap((prev) => (prev[toolId] === version ? prev : { ...prev, [toolId]: version }));
          }
        } catch {
          if (!cancelled) {
            setLatestMap((prev) => (prev[toolId] === null ? prev : { ...prev, [toolId]: null }));
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toolKey, configs]);

  // info refreshSignal 变化时强制重拉已安装工具 latest（绕过 fetchedRef）
  useEffect(() => {
    if (refreshSignal === 0) return;
    // info 卸载/信号重变时丢弃过期结果
    let cancelled = false;
    (async () => {
      for (const toolId of toolIdsRef.current) {
        // info 仅强刷托管安装中的工具（未安装工具无 latest 语义）
        if (configsRef.current[toolId]?.installStatus !== 'installed') continue;
        try {
          const res = await getLatestRef.current({ data: { toolId } });
          // info 版本在 setState 之外计算，避免渲染阶段读取响应体抛错
          if (!cancelled)
            setLatestMap((prev) => (
              (res?.data?.data?.version ?? null) === prev[toolId]
                ? prev
                : { ...prev, [toolId]: res?.data?.data?.version ?? null }
            ));
        } catch {
          if (!cancelled) setLatestMap((prev) => (prev[toolId] === null ? prev : { ...prev, [toolId]: null }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshSignal]);

  // info 订阅二进制工具变更广播（IpcMainKey.BinaryToolChanged）：安装/升级后刷新该工具 latest，卸载后清除缓存
  // info 载荷为主进程 BinaryToolChangeEvent（跨进程共享类型）；仅对已拉取过的工具直接刷新，
  // info 未拉取过的工具由上方 configs 驱动的初次拉取 effect 接管，避免与一次性拉取分支互相覆盖
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.BinaryToolChanged,
      (payload: unknown) => {
        const event = payload as BinaryToolChangeEvent;
        if (event.action === 'install' || event.action === 'upgrade') {
          if (!fetchedRef.current.has(event.toolId)) return;
          (async () => {
            try {
              const res = await getLatestRef.current({ data: { toolId: event.toolId } });
              const version = res?.data?.data?.version ?? null;
              setLatestMap((prev) => (
                prev[event.toolId] === version ? prev : { ...prev, [event.toolId]: version }
              ));
            } catch {
              setLatestMap((prev) => (
                prev[event.toolId] === null ? prev : { ...prev, [event.toolId]: null }
              ));
            }
          })();
        } else if (event.action === 'remove') {
          fetchedRef.current.delete(event.toolId);
          setLatestMap((prev) => {
            if (!(event.toolId in prev)) return prev;
            const next = { ...prev };
            delete next[event.toolId];
            return next;
          });
        }
      },
    );
    return () => unsubscribe?.();
  }, []);

  // info 应用事实快照（全链路接入 useToolSnapshots：applied/absent/broken/conflict）
  const [snapshots, setSnapshots] = useState<Record<string, { fact: BinaryApplication; latestVersion?: string }>>({});
  const [, getSnapshots] = useToolSnapshots();
  const getSnapshotsRef = useRef(getSnapshots);
  getSnapshotsRef.current = getSnapshots;

  // info 拉取全量应用事实快照（一次性；失败静默保留空）
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getSnapshotsRef.current();
        if (!cancelled) {
          const next = (res.data?.data ?? {}) as Record<string, { fact: BinaryApplication; latestVersion?: string }>;
          setSnapshots((prev) => (deepEqualJson(prev, next) ? prev : next));
        }
      } catch {
        if (!cancelled) setSnapshots((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toolKey, configs]);

  // info 派生每个工具的版本状态
  const statuses = useMemo(() => {
    const next: Record<string, VersionStatus> = {};
    for (const toolId of toolIds) {
      const state = configs[toolId];
      const installStatus = state?.installStatus ?? 'not-installed';
      // info 托管安装（mise 管理）：参与版本/升级管理
      const managed = installStatus === 'installed';
      // info 系统 PATH 已有安装：面板识别但不受托管（不升级/不卸载）
      const isSystem = installStatus === 'installed-system';
      // info 操作中（installing/updating/error-已装过）：旧产物仍在，视为已安装避免按钮态翻转
      const managing =
        installStatus === 'installing' ||
        installStatus === 'updating' ||
        (installStatus === 'error' && !!state?.version);
      const installed = managed || isSystem || managing;
      const current = managed && state?.version ? state.version : null;
      const latest = managed
        ? (latestMap[toolId] ?? snapshots[toolId]?.latestVersion ?? null)
        : null;
      next[toolId] = {
        installed,
        isSystemInstalled: isSystem,
        installStatus,
        installError: installStatus === 'error' ? state?.installError : undefined,
        current,
        latest,
        // info 已托管安装但取不到最新版本：界面显示「最新版本未知」而非「已是最新」
        latestUnknown: managed && latest === null,
        // info 应用事实（snapshot key = CodeCliId 值，直接索引；无快照则为 undefined）
        applicationFact: snapshots[toolId]?.fact,
        canUpgrade:
          managed &&
          latest !== null &&
          latest !== current &&
          (current ? isNewerVersion(latest, current) : true),
      };
    }
    return next;
  }, [toolIds, configs, latestMap, snapshots]);

  return statuses;
}

