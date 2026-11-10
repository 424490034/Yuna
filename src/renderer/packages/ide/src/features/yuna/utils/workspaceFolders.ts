/**
 * workspaceFolders — 渲染层多根工作区 folder 类型与文件标识工具（纯函数）。
 *
 * 文件标识四轨制（兼容核心）：
 * - 主项目：`tab:<rel>`（与历史格式逐字节一致，旧 tabs/diff 持久化零迁移）
 * - 参考项目：`tab:ref:<rootKey>:<rel>`
 * - 外部文件（工作区外拖入编辑器）：`tab:ext:<绝对路径>`
 * - Git 错误虚拟文档（只读，不落盘）：`tab:git-error:<时间戳>`
 */

/** 主项目固定 rootKey（与主进程 workspaceFolders 语义一致） */
export const MAIN_ROOT_KEY = 'main';

/**
 * 外部文件（工作区外拖入编辑器）虚拟根键，与主进程 workspacePath.EXTERNAL_ROOT_KEY 同值。
 * 该键下 rel 一律是绝对路径：主进程按绝对路径直读直写，不经过工作区沙箱。
 */
export const EXTERNAL_ROOT_KEY = 'ext';

/**
 * Git 错误虚拟文档根键：内容由内存提供、只读、永不落盘。
 * rel 为该次失败的唯一标识（时间戳），与磁盘路径无关。
 */
export const GIT_ERROR_ROOT_KEY = 'git-error';

/** folder 类型：主项目 / 参考项目 */
export type YunaFolderKind = 'main' | 'reference';

/** 工作区 folder（与主进程 RPC 返回形状一致） */
export interface YunaFolder {
  /** 稳定键：主项目为 'main'，参考项目为路径规范化键 */
  rootKey: string;
  /** 规范化绝对路径 */
  absPath: string;
  /** 展示名：basename 或别名 */
  name: string;
  /** folder 类型 */
  kind: YunaFolderKind;
  /** 目录可达性：false 表示主进程快照有记忆但磁盘已失联（渲染层降级展示且不再发起 fs/git 请求） */
  exists?: boolean;
}

/** 参考项目文件 tab id 前缀 */
const REF_FILE_ID_PREFIX = 'tab:ref:';

/** 外部文件 tab id 前缀 */
const EXTERNAL_FILE_ID_PREFIX = 'tab:ext:';

/** Git 错误虚拟文档 tab id 前缀 */
const GIT_ERROR_FILE_ID_PREFIX = `tab:${GIT_ERROR_ROOT_KEY}:`;

/** 统一相对路径为正斜杠 */
function normalizeRel(rel: string): string {
  return rel.replace(/\\/g, '/');
}

/**
 * 生成文件 tab 标识：主项目 `tab:<rel>`；参考项目 `tab:ref:<rootKey>:<rel>`。
 * rootKey 缺省/空一律视为主项目（旧调用零改动）。
 */
export function fileIdFor(rootKey: string, rel: string): string {
  const normRel = normalizeRel(rel);
  if (!rootKey || rootKey === MAIN_ROOT_KEY) {
    return `tab:${normRel}`;
  }
  return `${REF_FILE_ID_PREFIX}${rootKey}:${normRel}`;
}

/**
 * 生成外部文件 tab 标识：`tab:ext:<绝对路径>`。
 * 不复用 fileIdFor：外部文件的 rel 是绝对路径，按参考项目格式会写成 `tab:ref:ext:<abs>`，
 * 解析时 rootKey 匹配不到任何 folder（ext 不是 folder 键）而丢失归属。
 */
export function externalFileIdFor(absPath: string): string {
  return `${EXTERNAL_FILE_ID_PREFIX}${normalizeRel(absPath)}`;
}

/**
 * 生成 Git 错误虚拟文档 tab 标识：`tab:git-error:<时间戳>`。
 * 与外部文件同理不复用 fileIdFor：该键不是 folder 键，走参考项目分支会解析成悬空归属。
 */
export function gitErrorDocIdFor(id: string): string {
	return `${GIT_ERROR_FILE_ID_PREFIX}${id}`;
}

/**
 * 解析文件 tab 标识；非法格式返回 null。
 * 参考项目 id 的 rootKey 内含冒号（如 `d:/code/x`），采用「已知 folders 最长前缀匹配」还原，
 * folders 未提供时回退盘符正则/首个冒号启发式。
 */
export function parseFileId(
  fileId: string,
  folders?: YunaFolder[],
): { rootKey: string; rel: string } | null {
  // info Git 错误虚拟文档分支先于外部文件判定：同为非 folder 键，误落参考分支会丢归属
  if (fileId.startsWith(GIT_ERROR_FILE_ID_PREFIX)) {
    return {
      rootKey: GIT_ERROR_ROOT_KEY,
      rel: fileId.slice(GIT_ERROR_FILE_ID_PREFIX.length),
    };
  }
  // info 外部文件分支必须最先判定：落到参考分支会被按 rootKey=ext 解析成 folder 不存在的悬空归属
  if (fileId.startsWith(EXTERNAL_FILE_ID_PREFIX)) {
    return {
      rootKey: EXTERNAL_ROOT_KEY,
      rel: fileId.slice(EXTERNAL_FILE_ID_PREFIX.length),
    };
  }
  if (fileId.startsWith(REF_FILE_ID_PREFIX)) {
    const rest = fileId.slice(REF_FILE_ID_PREFIX.length);
    if (folders && folders.length > 0) {
      // info 已知 folder 最长前缀匹配（rootKey 按长度降序，防前缀包含误命中）
      const sorted = [...folders]
        .filter((f) => f.rootKey !== MAIN_ROOT_KEY)
        .sort((a, b) => b.rootKey.length - a.rootKey.length);
      for (const folder of sorted) {
        if (rest.startsWith(`${folder.rootKey}:`)) {
          return {
            rootKey: folder.rootKey,
            rel: rest.slice(folder.rootKey.length + 1),
          };
        }
      }
      return null;
    }
    // info 无 folders 上下文的降级：Windows 盘符 rootKey（x:/...）用正则剥盘符后取首冒号；否则首冒号
    const driveMatch = /^([a-z]:\/[^:]+):(.*)$/.exec(rest);
    if (driveMatch) {
      return { rootKey: driveMatch[1], rel: driveMatch[2] };
    }
    const sepIndex = rest.indexOf(':');
    if (sepIndex <= 0) {
      return null;
    }
    return { rootKey: rest.slice(0, sepIndex), rel: rest.slice(sepIndex + 1) };
  }
  if (fileId.startsWith('tab:')) {
    return { rootKey: MAIN_ROOT_KEY, rel: fileId.slice(4) };
  }
  return null;
}

/**
 * 展示名消歧：主项目返回纯相对路径；参考项目返回 `项目名 • 相对路径`（多根 label 语义）。
 * 未知参考项目降级为纯相对路径。
 */
export function displayNameFor(folders: YunaFolder[], rootKey: string, rel: string): string {
  const normRel = normalizeRel(rel);
  if (!rootKey || rootKey === MAIN_ROOT_KEY) {
    return normRel;
  }
  // info 外部文件标签只展示文件名：绝对路径过长，目录信息由 tab tooltip 承载
  if (rootKey === EXTERNAL_ROOT_KEY) {
    return normRel.split('/').filter(Boolean).pop() ?? normRel;
  }
  // info Git 错误虚拟文档无消歧前缀：一次失败只对应一个文档
  if (rootKey === GIT_ERROR_ROOT_KEY) {
    return normRel;
  }
  const folder = folders.find((f) => f.rootKey === rootKey);
  return folder ? `${folder.name} • ${normRel}` : normRel;
}

/**
 * 主 folder 是否已就绪到指定工作区根：布局恢复前必须等文件夹列表换成新工作区，
 * 否则参考项目 tab 会被旧 folder 列表误判为幽灵并剪除。
 */
export function workspaceMainFolderMatches(
  folders: YunaFolder[],
  workspaceRoot: string | null | undefined
): boolean {
  const rootKey = absPathCompareKey(workspaceRoot ?? '');
  if (!rootKey) {
    return false;
  }
  const main = folders.find((folder) => folder.rootKey === MAIN_ROOT_KEY);
  return main != null && absPathCompareKey(main.absPath) === rootKey;
}

/** 打开目标归属：文件标识二元组（rootKey + 路径；ext 轨的 rel 为绝对路径） */
export type WorkspaceFileTarget = { rootKey: string; rel: string };

/**
 * 绝对路径形态判定（Windows 盘符 `d:/`、UNC `\\` 或 `//`、POSIX 根 `/`）。
 * 用于区分工具参数里的绝对路径与工作区相对路径：前者必须先做归属解析，
 * 否则会被当成工作区相对路径越界拒绝（打开后编辑器空白）。
 */
export function isAbsoluteFilePathLike(p: string): boolean {
  const s = p.trim();
  return /^[a-zA-Z]:[\\/]/.test(s) || /^[\\/]/.test(s);
}

/** 绝对路径比较键：分隔符归一 + 去尾分隔符 + 小写（Windows 路径不区分大小写） */
function absPathCompareKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/**
 * 解析打开目标的归属根：
 * - 相对路径：按 fallbackRootKey（缺省主项目）直通，路径原样返回；
 * - 绝对路径：参考根 → 主根做前缀匹配（最长前缀优先）命中即返回相对路径；
 *   均未命中回落 ext 轨（rel 承载绝对路径，主进程按绝对路径直读直写）。
 */
export function resolveFileTarget(
  rawPath: string,
  options: {
    /** 当前窗口已挂载 folder 列表（主根 + 参考根） */
    folders?: YunaFolder[];
    /** 主根绝对路径（多根工作区下 workspace 可能是配置文件路径，须取主条目 absPath） */
    mainRootAbs?: string | null;
    /** 相对路径的归属根键（缺省主项目） */
    fallbackRootKey?: string;
  },
): WorkspaceFileTarget {
  const raw = rawPath.trim();
  const fallbackRootKey = options.fallbackRootKey || MAIN_ROOT_KEY;
  if (!raw || !isAbsoluteFilePathLike(raw)) {
    return { rootKey: fallbackRootKey, rel: raw };
  }
  const posix = raw.replace(/\\/g, '/');
  const fileKey = absPathCompareKey(posix);
  let matched: { rootKey: string; prefixLength: number } | null = null;
  for (const folder of options.folders ?? []) {
    if (folder.rootKey === MAIN_ROOT_KEY || folder.exists === false || !folder.absPath) {
      continue;
    }
    const folderKey = absPathCompareKey(folder.absPath);
    if (!folderKey || !fileKey.startsWith(`${folderKey}/`)) {
      continue;
    }
    // info 前缀最长优先：多个参考根存在包含关系时取更具体的一个
    if (!matched || folderKey.length > matched.prefixLength) {
      matched = { rootKey: folder.rootKey, prefixLength: folderKey.length };
    }
  }
  if (matched) {
    return { rootKey: matched.rootKey, rel: posix.slice(matched.prefixLength + 1) };
  }
  const mainKey = absPathCompareKey(options.mainRootAbs ?? '');
  if (mainKey && fileKey.startsWith(`${mainKey}/`)) {
    return { rootKey: MAIN_ROOT_KEY, rel: posix.slice(mainKey.length + 1) };
  }
  return { rootKey: EXTERNAL_ROOT_KEY, rel: posix };
}
