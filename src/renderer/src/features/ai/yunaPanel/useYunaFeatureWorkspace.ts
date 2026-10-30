// info 抽屉固定工作区：读取主进程注入的 yuna-ai 映射（URL 参数），缺失时回退 RPC 解析
import { useEffect, useMemo, useState } from 'react';

/** 抽屉入口固定工作区类型 */
export type YunaFeatureWorkspaceKind =
  | 'edge'
  | 'terminal'
  | 'terminal-integration'
  | 'wallpaper';

/** 主进程注入的固定工作区映射形状 */
interface YunaAiWorkspacesPayload {
  /** 全局工作区根（<home>/yuna-ai） */
  root: string;
  /** 四个抽屉的固定工作区绝对路径 */
  features: Record<YunaFeatureWorkspaceKind, string>;
  /** 历史会话收纳目录 */
  legacy: string;
}

/** 从当前窗口 URL 读取固定工作区映射（同步，保证首帧即用正确工作区） */
function readYunaAiWorkspacesFromUrl(): YunaAiWorkspacesPayload | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = new URLSearchParams(window.location.search).get('yunaAiWorkspaces');
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as YunaAiWorkspacesPayload;
    return parsed && parsed.features ? parsed : null;
  } catch {
    return null;
  }
}

/** 按抽屉入口解析固定工作区（缺失时异步兜底） */
export function useYunaFeatureWorkspace(
  kind: YunaFeatureWorkspaceKind,
): string | undefined {
  // info URL 注入映射只在挂载时解析一次
  const fromUrl = useMemo(() => readYunaAiWorkspacesFromUrl(), []);
  const [resolved, setResolved] = useState<string | undefined>(
    () => fromUrl?.features?.[kind],
  );

  // info URL 缺失时经 RPC 解析并创建目录
  useEffect(() => {
    if (resolved) {
      return;
    }
    const shell = window.yunaShell;
    if (!shell) {
      return;
    }
    let cancelled = false;
    void shell
      .invoke('workspace:resolveFeatureRoot', kind)
      .then((result) => {
        const path = (result as { ok?: boolean; path?: string } | null)?.path;
        if (!cancelled && typeof path === 'string' && path.length > 0) {
          setResolved(path);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [kind, resolved]);

  return resolved;
}
