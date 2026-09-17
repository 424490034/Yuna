/**
 * workspaceFolders — 渲染层多根工作区 folder 类型与文件标识工具（纯函数）。
 *
 * 文件标识双轨制（兼容核心）：
 * - 主项目：`tab:<rel>`（与历史格式逐字节一致，旧 tabs/diff 持久化零迁移）
 * - 参考项目：`tab:ref:<rootKey>:<rel>`
 */

/** 主项目固定 rootKey（与主进程 workspaceFolders 语义一致） */
export const MAIN_ROOT_KEY = 'main';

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
 * 解析文件 tab 标识；非法格式返回 null。
 * 参考项目 id 的 rootKey 内含冒号（如 `d:/code/x`），采用「已知 folders 最长前缀匹配」还原，
 * 对齐 VS Code foldersMap.findSubstr 思想；folders 未提供时回退盘符正则/首个冒号启发式。
 */
export function parseFileId(
  fileId: string,
  folders?: YunaFolder[],
): { rootKey: string; rel: string } | null {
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
 * 展示名消歧：主项目返回纯相对路径；参考项目返回 `项目名 • 相对路径`（对齐 VS Code 多根 label 语义）。
 * 未知参考项目降级为纯相对路径。
 */
export function displayNameFor(folders: YunaFolder[], rootKey: string, rel: string): string {
  const normRel = normalizeRel(rel);
  if (!rootKey || rootKey === MAIN_ROOT_KEY) {
    return normRel;
  }
  const folder = folders.find((f) => f.rootKey === rootKey);
  return folder ? `${folder.name} • ${normRel}` : normRel;
}
