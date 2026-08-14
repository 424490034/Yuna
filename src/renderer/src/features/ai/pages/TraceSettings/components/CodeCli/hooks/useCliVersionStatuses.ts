// info 编码 CLI 工具版本状态聚合 hook
// info 差异：installed/current 从后端 store configs 派生（installStatus/version），latest 调 getLatestVersion（npm view）
import { useEffect, useMemo, useRef, useState } from 'react';
import { gt as semverGt, valid as semverValid } from 'semver';
import { useGetLatestCodeCliVersion } from '../../../../../../../apis/aiRuntime/codeCli';
import type { CodeCliConfigs, CodeCliId } from '../../../../../../../../../shared/types/codeCli';
import type { VersionStatus } from '../types';

/** 版本比较：合法 semver 用 gt 判定，非法版本退化为字符串不等 */
function isNewerVersion(latest: string, current: string): boolean {
  const latestClean = semverValid(latest);
  const currentClean = semverValid(current);
  if (latestClean && currentClean) return semverGt(latestClean, currentClean);
  return latest !== current;
}

/** 编码 CLI 工具版本状态聚合 hook */
export function useCliVersionStatuses(
  toolIds: readonly CodeCliId[],
  configs: CodeCliConfigs,
): Record<string, VersionStatus> {
  // info npm 最新版本缓存（已拉取过的工具不再重复请求）
  const [latestMap, setLatestMap] = useState<Record<string, string | null>>({});
  // info 已拉取最新版本的工具有序集合
  const fetchedRef = useRef<Set<string>>(new Set());
  const [, getLatest] = useGetLatestCodeCliVersion();
  const toolKey = toolIds.join('|');

  // info 对已安装工具拉取 npm 最新版本（一次性，失败静默保留 null）
  useEffect(() => {
    let cancelled = false;
    const pending = toolIds.filter(
      (id) => configs[id]?.installStatus === 'installed' && !fetchedRef.current.has(id),
    );
    if (pending.length === 0) return;
    (async () => {
      for (const toolId of pending) {
        fetchedRef.current.add(toolId);
        try {
          const res = await getLatest({ data: { toolId } });
          if (!cancelled) {
            setLatestMap((prev) => ({ ...prev, [toolId]: res.data?.data?.version ?? null }));
          }
        } catch {
          if (!cancelled) {
            setLatestMap((prev) => ({ ...prev, [toolId]: null }));
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toolKey, configs, getLatest, toolIds]);

  // info 派生每个工具的版本状态
  const statuses = useMemo(() => {
    const next: Record<string, VersionStatus> = {};
    for (const toolId of toolIds) {
      const state = configs[toolId];
      const installed = state?.installStatus === 'installed';
      const current = state?.version ? state.version : null;
      const latest = latestMap[toolId] ?? null;
      next[toolId] = {
        installed,
        current,
        latest,
        canUpgrade:
          installed &&
          latest !== null &&
          latest !== current &&
          (current ? isNewerVersion(latest, current) : true),
      };
    }
    return next;
  }, [toolIds, configs, latestMap]);

  return statuses;
}
