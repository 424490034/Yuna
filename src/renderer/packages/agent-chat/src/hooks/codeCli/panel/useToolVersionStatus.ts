// info 编码 CLI 每工具版本状态派生（store 切片基线 + 依赖者卸载阻断懒查询合并）
// info 合并结果不写回 store，仅本工具面板本地消费
import { useEffect, useMemo, useState } from 'react';
import type { TFunction } from '../../../i18n/types';
import type { VersionStatus } from '../types';

// info 每工具版本状态派生依赖
interface UseToolVersionStatusDeps {
  // info 目标工具 id
  toolId: string;
  // info store 中本工具版本状态切片
  status: VersionStatus | undefined;
  // info store 中本工具安装错误
  installError: string | undefined;
  // info 依赖者懒查询函数
  getDependents: (toolId: string) => Promise<string[]>;
  // info i18n 翻译函数
  t: TFunction;
}

// info 每工具版本状态派生 hook
export function useToolVersionStatus({
  toolId,
  status,
  installError,
  getDependents,
  t,
}: UseToolVersionStatusDeps) {
  // info 卸载阻断懒查询（挂载/工具变化时查询）
  const [dependents, setDependents] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    setDependents([]);
    getDependents(toolId).then((names) => {
      if (!cancelled) setDependents(names);
    });
    return () => {
      cancelled = true;
    };
  }, [toolId, getDependents]);

  // info 版本状态基线与卸载阻断合并
  const versionStatus = useMemo(() => {
    const baseStatus: VersionStatus = status ?? {
      installed: false,
      current: null,
      latest: null,
      canUpgrade: false,
    };
    if (dependents.length === 0) return baseStatus;
    return {
      ...baseStatus,
      uninstallBlockReason: t('settings.codeCli.version.dependentsBlock', {
        deps: dependents.join('、'),
      }),
    };
  }, [status, dependents, t]);

  return { versionStatus, currentInstallError: installError };
}
