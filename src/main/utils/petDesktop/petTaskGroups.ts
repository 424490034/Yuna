/** 临时会话（无工作区归属）分组名 */
export const TEMP_WORKSPACE_NAME = '临时会话';

/** 无标题会话回退名 */
export const UNTITLED_THREAD_TITLE = '未命名会话';

/** 会话分组输入行（主进程快照最小投影） */
export type PetTaskThreadInput = {
  /** 会话 id */
  id: string;
  /** 会话标题 */
  title: string;
  /** 归属工作区身份键（null/空=临时会话） */
  workspaceRoot: string | null;
  /** 最后更新时间戳（毫秒） */
  updatedAt: number;
};

/** 运行中轮次输入行 */
export type PetTaskRunningInput = {
  /** 会话 id */
  threadId: string;
  /** 轮次开始时间戳（毫秒） */
  startedAt: number;
};

/** 分组内会话行（渲染层直接消费） */
export type PetTaskThreadRow = {
  /** 会话 id */
  id: string;
  /** 会话标题（已归一） */
  title: string;
  /** 最后更新时间戳（毫秒） */
  updatedAt: number;
  /** 是否有运行中轮次 */
  running: boolean;
  /** 运行中轮次开始时间戳（毫秒；未运行为 null） */
  startedAt: number | null;
};

/** 工作区分组（渲染层直接消费） */
export type PetTaskWorkspaceGroup = {
  /** 工作区身份键（null=临时会话） */
  root: string | null;
  /** 工作区磁盘路径（临时会话可能为 null） */
  path: string | null;
  /** 工作区展示名（目录名；临时会话为固定文案） */
  name: string;
  /** 分组内最新更新时间戳（毫秒，用于分组排序） */
  latestUpdatedAt: number;
  /** 分组内会话行（运行中优先，其余按更新时间倒序） */
  threads: PetTaskThreadRow[];
};

/** 移除尾部路径分隔符（Windows/POSIX 兼容） */
const stripTrailingSeparators = (value: string): string => value.replace(/[\\/]+$/, '');

/** 取路径最后一段作为展示名（无有效段时回退全路径） */
const basenameOf = (value: string): string => {
  const segments = value.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] ?? value;
};

/**
 * 工作区身份键解码：folder: 取磁盘路径与目录名；
 * untitled:/file: 与非身份键路径统一归入临时会话语义（路径仍保留供展示）。
 */
export const decodeWorkspaceRoot = (
  root: string | null,
): { path: string | null; name: string } => {
  if (!root || !root.trim()) {
    return { path: null, name: TEMP_WORKSPACE_NAME };
  }
  const trimmed = root.trim();
  if (trimmed.startsWith('folder:')) {
    const raw = stripTrailingSeparators(trimmed.slice('folder:'.length));
    return { path: raw, name: basenameOf(raw) };
  }
  const separatorIndex = trimmed.indexOf(':');
  const rawPath =
    separatorIndex >= 0 ? stripTrailingSeparators(trimmed.slice(separatorIndex + 1)) : trimmed;
  return { path: rawPath || null, name: TEMP_WORKSPACE_NAME };
};

/** 标题归一（去空白；空标题回退固定文案） */
const normalizeTitle = (title: string): string => {
  const trimmed = (title ?? '').trim();
  return trimmed || UNTITLED_THREAD_TITLE;
};

/**
 * 聚合会话分组：按工作区分组、标记运行态、组内运行中优先其余按更新时间倒序、
 * 分组按「含运行中轮次优先，其次最新更新时间倒序」。纯函数，便于单测与主进程 RPC 复用。
 */
export const buildPetTaskGroups = (
  threads: readonly PetTaskThreadInput[],
  running: readonly PetTaskRunningInput[],
): PetTaskWorkspaceGroup[] => {
  const runningStartedAt = new Map(running.map((item) => [item.threadId, item.startedAt]));
  const groups = new Map<string, PetTaskWorkspaceGroup>();

  for (const item of threads) {
    const root = item.workspaceRoot && item.workspaceRoot.trim() ? item.workspaceRoot : null;
    const groupKey = root ?? '__temp__';
    let group = groups.get(groupKey);
    if (!group) {
      const decoded = decodeWorkspaceRoot(root);
      group = {
        root,
        path: decoded.path,
        name: decoded.name,
        latestUpdatedAt: 0,
        threads: [],
      };
      groups.set(groupKey, group);
    }
    const startedAt = runningStartedAt.get(item.id) ?? null;
    group.threads.push({
      id: item.id,
      title: normalizeTitle(item.title),
      updatedAt: item.updatedAt,
      running: startedAt !== null,
      startedAt,
    });
    group.latestUpdatedAt = Math.max(group.latestUpdatedAt, item.updatedAt);
  }

  const list = [...groups.values()];
  for (const group of list) {
    group.threads.sort((a, b) => {
      if (a.running !== b.running) {
        return a.running ? -1 : 1;
      }
      return b.updatedAt - a.updatedAt;
    });
  }
  list.sort((a, b) => {
    // info 含运行中轮次的分组优先（任务面板以进行中事项为第一视图），同态按最新更新时间倒序
    const aRunning = a.threads.some((t) => t.running);
    const bRunning = b.threads.some((t) => t.running);
    if (aRunning !== bRunning) {
      return aRunning ? -1 : 1;
    }
    return b.latestUpdatedAt - a.latestUpdatedAt;
  });
  return list;
};
