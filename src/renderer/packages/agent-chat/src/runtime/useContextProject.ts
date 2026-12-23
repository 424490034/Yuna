// info 上下文项目绑定：按入口来源计算默认项目根，并提供窗口级项目切换
// info 仅维护渲染层本地状态，不调用 workspace:openPath，避免污染 IDE 全局工作区根
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// info 入口类型
export type ContextProjectKind = 'terminal' | 'wallpaper' | 'edge' | 'agent';

// info Edge 标签页最小上下文（仅取展示所需字段）
export interface ContextProjectTabInfo {
  // info 页面标题
  title?: string;
  // info 页面地址
  url?: string;
}

// info hook 输入
export interface UseContextProjectParams {
  // info 入口类型（决定默认项目来源）
  kind: ContextProjectKind;
  // info 终端当前工作目录（终端入口优先使用）
  cwd?: string;
  // info 当前工作区 / 已配置目录 / 绑定工作区
  workspacePath?: string;
  // info Edge 当前标签页（无工作区时用于可解释标签）
  tabInfo?: ContextProjectTabInfo | null;
}

// info hook 输出
export interface ContextProjectResult {
  // info 当前项目根（无项目时为 null）
  projectPath: string | null;
  // info 项目标签（无项目时为 null）
  projectLabel: string | null;
  // info 拉起目录选择并切换项目
  selectProject: () => Promise<void>;
  // info 项目切换进行中
  projectBusy: boolean;
  // info 最近一次切换失败原因
  error: string | null;
}

// info 平台壳类型
type YunaShell = NonNullable<Window['yunaShell']>;

// info 目录选择返回
interface PickFolderResponse {
  // info 是否成功
  ok?: boolean;
  // info 用户是否取消
  canceled?: boolean;
  // info 所选目录绝对路径
  path?: string;
  // info 失败错误码
  error?: string;
}

// info 工作区查询返回
interface WorkspaceGetResponse {
  // info 是否成功
  ok?: boolean;
  // info 当前工作区根
  root?: string | null;
}

// info 需要读取当前工作区的非终端入口
const WORKSPACE_RESOLVE_KINDS: ReadonlySet<ContextProjectKind> = new Set([
  'wallpaper',
  'edge',
  'agent',
]);

// info 归一化路径：空白返回 null，其余去除首尾空白
function normalizePath(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// info 取路径最后一段作为项目标签（兼容 Windows 与 POSIX 分隔符）
function basenameOf(pathValue: string): string {
  // info 去除尾部路径分隔符后的路径
  const normalized = pathValue.replace(/[\\/]+$/, '');
  // info 最后一个分隔符位置
  const separatorIndex = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return separatorIndex >= 0 ? normalized.slice(separatorIndex + 1) : normalized;
}

// info 从标签页 URL 提取主机名（非法地址原样展示，空值返回 null）
function hostnameOf(url: string | undefined): string | null {
  // info 去空白后的地址
  const raw = (url ?? '').trim();
  if (!raw) {
    return null;
  }
  try {
    return new URL(raw).hostname || raw;
  } catch {
    return raw;
  }
}

// info 读取当前窗口桥（未安装时为空）
function readShell(): YunaShell | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return window.yunaShell;
}

// info 上下文项目绑定 hook
export function useContextProject(params: UseContextProjectParams): ContextProjectResult {
  const { kind, cwd, workspacePath, tabInfo } = params;
  // info 用户手动选择的项目根（窗口级内存状态）
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  // info 非终端入口自动读取的当前工作区根
  const [resolvedPath, setResolvedPath] = useState<string | null>(null);
  // info 项目切换进行中
  const [projectBusy, setProjectBusy] = useState(false);
  // info 最近一次切换失败原因
  const [error, setError] = useState<string | null>(null);
  // info 切换并发门闩（覆盖同一事件循环内的连点）
  const selectingRef = useRef(false);

  // info 来源上下文变化时清除手动选择，恢复「终端 cwd 优先」等来源语义
  useEffect(() => {
    setSelectedPath(null);
  }, [cwd, kind, workspacePath]);

  // info 非终端入口缺少显式目录时读取当前工作区根（只读查询，不挂载工作区）
  useEffect(() => {
    // info 终端仅认 cwd/显式目录
    if (!WORKSPACE_RESOLVE_KINDS.has(kind) || normalizePath(workspacePath)) {
      setResolvedPath(null);
      return;
    }
    // info 窗口桥未安装时安全降级
    const shell = readShell();
    if (!shell) {
      setResolvedPath(null);
      return;
    }
    // info 异步查询结果只在未取消时写回
    let cancelled = false;
    void (async () => {
      try {
        const response = (await shell.invoke('workspace:get')) as WorkspaceGetResponse | null;
        if (cancelled) {
          return;
        }
        setResolvedPath(normalizePath(response?.root));
      } catch {
        if (!cancelled) {
          setResolvedPath(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, workspacePath]);

  // info 来源默认项目根：终端优先 cwd，其余优先显式目录再回落当前工作区
  const sourcePath = useMemo(() => {
    if (kind === 'terminal') {
      return normalizePath(cwd) ?? normalizePath(workspacePath);
    }
    return normalizePath(workspacePath) ?? resolvedPath;
  }, [cwd, kind, resolvedPath, workspacePath]);

  // info 当前项目根：手动切换优先于来源默认值
  const projectPath = selectedPath ?? sourcePath;

  // info 项目标签：项目根末段；Edge 无项目时回落到标签页主机名
  const projectLabel = useMemo(() => {
    if (projectPath) {
      return basenameOf(projectPath);
    }
    return kind === 'edge' ? hostnameOf(tabInfo?.url) : null;
  }, [kind, projectPath, tabInfo?.url]);

  // info 切换项目：拉起目录选择，仅在本地记录所选路径，不自动切换线程
  const selectProject = useCallback(async (): Promise<void> => {
    if (selectingRef.current) {
      return;
    }
    // info 窗口桥未就绪时给出可见失败，不伪造选择结果
    const shell = readShell();
    if (!shell) {
      setError('无法切换项目：窗口桥未就绪');
      return;
    }
    selectingRef.current = true;
    setProjectBusy(true);
    setError(null);
    try {
      const response = (await shell.invoke('workspace:pickFolder')) as
        | PickFolderResponse
        | null
        | undefined;
      // info 用户取消：保持原项目且不提示错误
      if (!response || response.canceled === true) {
        return;
      }
      // info 主进程拒绝或路径缺失：统一可见失败
      const picked = response.ok === false ? null : normalizePath(response.path);
      if (!picked) {
        setError('切换项目失败，请重试');
        return;
      }
      setSelectedPath(picked);
    } catch {
      setError('切换项目失败，请重试');
    } finally {
      selectingRef.current = false;
      setProjectBusy(false);
    }
  }, []);

  return { projectPath, projectLabel, selectProject, projectBusy, error };
}
