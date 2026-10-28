// info OperatingFloor 工作区分组纯函数：路径治理、折叠判定与线程归属
import type { ThreadInfo } from '../../../../../../packages/ide/src/features/yuna/panelEntry';

// info 无工作区时的全局线程分组标识
export const GLOBAL_WORKSPACE_PATH = '';

// info 工作区路径统一键：去空白、反斜杠转正斜杠、转小写
export function normalizeWorkspaceKey(path: string): string {
  return path.trim().replace(/\\/g, '/').toLowerCase();
}

// info 工作区展示名：取路径最后一段
export function workspaceDisplayName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

// info 工作区父目录：取最后一段之前的绝对路径
export function workspaceParent(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index > 0 ? normalized.slice(0, index) : '';
}

// info 是否组合工作区文件身份
export function isWorkspaceFile(path: string): boolean {
  return /\.yuna-workspace$/i.test(path);
}

// info 侧栏工作区发现参数
export interface SelectWorkspacePathsParams {
  // info 候选路径（当前工作区在前，其后为最近打开）
  orderedPaths: readonly string[];
  // info 已隐藏路径
  hiddenPaths: Iterable<string>;
  // info 当前工作区（隐藏过滤豁免）
  currentWorkspace: string | null;
}

// info 选出侧栏展示的工作区路径：去重、隐藏过滤、当前工作区必选
export function selectWorkspacePaths(
  params: SelectWorkspacePathsParams,
): string[] {
  const { orderedPaths, hiddenPaths, currentWorkspace } = params;
  const currentKey = currentWorkspace ? normalizeWorkspaceKey(currentWorkspace) : null;
  const hiddenKeys = new Set<string>();
  for (const path of hiddenPaths) {
    const key = normalizeWorkspaceKey(path);
    if (key && key !== currentKey) {
      hiddenKeys.add(key);
    }
  }

  const seen = new Set<string>();
  const visible: string[] = [];
  for (const path of orderedPaths) {
    const key = normalizeWorkspaceKey(path);
    if (!path || !key || seen.has(key) || hiddenKeys.has(key)) {
      continue;
    }
    seen.add(key);
    visible.push(path);
  }

  if (!currentKey || seen.has(currentKey)) {
    return visible;
  }
  return [...visible, currentWorkspace as string];
}

// info 工作区是否折叠
export function isWorkspaceCollapsed(
  path: string,
  collapsedPaths: Iterable<string>,
): boolean {
  const key = normalizeWorkspaceKey(path);
  for (const item of collapsedPaths) {
    if (normalizeWorkspaceKey(item) === key) {
      return true;
    }
  }
  return false;
}

// info 线程按今日/归档切分（保持服务端顺序）
export function splitThreadsByToday(
  threads: readonly ThreadInfo[],
): { todayThreads: ThreadInfo[]; archivedThreads: ThreadInfo[] } {
  const todayThreads: ThreadInfo[] = [];
  const archivedThreads: ThreadInfo[] = [];
  for (const thread of threads) {
    if (thread.isToday) {
      todayThreads.push(thread);
    } else {
      archivedThreads.push(thread);
    }
  }
  return { todayThreads, archivedThreads };
}

// info 线程归属解析参数
export interface ResolveWorkspaceThreadsParams {
  // info 目标工作区路径
  path: string;
  // info 当前工作区
  currentWorkspace: string | null;
  // info 当前工作区实时线程
  currentThreads: readonly ThreadInfo[];
  // info 侧栏按工作区键缓存的线程
  sidebarThreadsByPathKey: Record<string, ThreadInfo[]>;
  // info 工作区线程快照读取器
  getCachedThreads: (path: string) => ThreadInfo[] | null;
}

// info 参考项目展示行
export interface WorkspaceReferenceRow {
  // info 参考项目根键
  rootKey: string;
  // info 参考项目展示名
  name: string;
}

// info 读取历史工作区的参考项目记忆
export function readWorkspaceReferences(
  refsByPath: Record<string, string[]>,
  path: string,
): WorkspaceReferenceRow[] {
  const identity = normalizeWorkspaceKey(path).replace(/\/+$/, '');
  const refs =
    refsByPath[`folder:${identity}`] ??
    refsByPath[`file:${identity}`] ??
    refsByPath[`untitled:${identity}`] ??
    refsByPath[identity] ??
    [];
  return refs.map((refPath) => {
    const normalized = refPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const parts = normalized.toLowerCase().split('/').filter(Boolean);
    return {
      rootKey: normalized.toLowerCase(),
      name: parts[parts.length - 1] ?? normalized,
    };
  });
}

// info 解析工作区对应线程：当前工作区实时优先，其余读侧栏缓存
export function resolveWorkspaceThreads(
  params: ResolveWorkspaceThreadsParams,
): ThreadInfo[] {
  const { path, currentWorkspace, currentThreads, sidebarThreadsByPathKey, getCachedThreads } =
    params;
  const key = normalizeWorkspaceKey(path);
  const isCurrent = path === GLOBAL_WORKSPACE_PATH
    ? currentWorkspace == null
    : Boolean(currentWorkspace) && normalizeWorkspaceKey(currentWorkspace as string) === key;

  if (isCurrent) {
    return currentThreads as ThreadInfo[];
  }
  const cached = sidebarThreadsByPathKey[key];
  if (cached) {
    return cached;
  }
  return getCachedThreads(path) ?? [];
}
