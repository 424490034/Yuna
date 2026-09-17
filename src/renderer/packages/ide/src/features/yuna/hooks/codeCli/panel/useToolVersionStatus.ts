// info 编码 CLI 每工具版本状态派生（核心层基线 + 依赖者卸载阻断懒查询合并；从视图模型拆分）
// info 合并结果不写回核心层 statuses，仅本工具面板本地消费
import { useEffect, useMemo, useState } from 'react';
import type { TFunction } from '../../../i18n/types';
import type { CodeCliCore } from '../useCodeCliCore';

// info 每工具版本状态派生依赖
interface UseToolVersionStatusDeps {
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 核心层版本状态聚合
  statuses: CodeCliCore['statuses'];
  // info 核心层最近一次安装/升级错误
  installError: CodeCliCore['installError'];
  // info 核心层依赖者懒查询函数
  getDependents: (toolId: string) => Promise<string[]>;
  // info i18n 翻译函数（卸载阻断文案）
  t: TFunction;
}

// info 每工具版本状态派生 hook
export function useToolVersionStatus({
  toolId,
  statuses,
  installError,
  getDependents,
  t,
}: UseToolVersionStatusDeps) {
  // info 卸载阻断懒查询（挂载/工具变化时查询本工具依赖者）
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

  // info 当前工具版本状态基线
  const baseStatus = statuses[toolId];
  // info 版本状态基线与卸载阻断合并（不写回核心层 statuses）
  const versionStatus = useMemo(() => {
    const status = baseStatus ?? { installed: false, current: null, latest: null, canUpgrade: false };
    // info 无依赖者时原样返回
    if (dependents.length === 0) return status;
    return {
      ...status,
      uninstallBlockReason: t('settings.codeCli.version.dependentsBlock', {
        deps: dependents.join('、'),
      }),
    };
  }, [baseStatus, dependents, t]);

  // info 归属当前工具的安装/升级错误
  const currentInstallError =
    installError?.toolId === toolId ? installError.message : undefined;

  return { versionStatus, currentInstallError };
}
