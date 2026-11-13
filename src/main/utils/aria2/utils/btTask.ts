import { isAbsolute, relative, resolve } from 'node:path';

/** 重新添加任务模式 */
export type ReAddMode = 'retry' | 'redownload' | 'reseed';

/** 任务文件的最小结构 */
export interface BtTaskFileLike {
  /** 文件完整路径 */
  path: string;
  /** 文件下载源 */
  uris?: Array<{ uri?: string }>;
}

/** 单条任务 URI */
export interface TaskUriEntry {
  /** URI 地址 */
  uri?: string;
}

/** 任务 URI 分组，兼容平铺与嵌套结构 */
export type TaskUriGroup = TaskUriEntry | TaskUriEntry[];

/** 重加模式校验参数 */
export interface ReAddModeCheckParams {
  /** 重加模式 */
  mode: ReAddMode;
  /** 任务当前状态 */
  status: string;
  /** 是否为 BT 任务 */
  isBt: boolean;
}

/** 重加选项构建参数 */
export interface BuildReAddOptionsParams {
  /** 重加模式 */
  mode: ReAddMode;
  /** 原任务选项（驼峰格式） */
  originalOptions?: Record<string, unknown>;
  /** 是否允许覆盖已有文件 */
  overwrite?: boolean;
}

/** 磁力链接构建参数 */
export interface BuildMagnetUriParams {
  /** 种子 info hash */
  infoHash: string;
  /** 显示名称 */
  name?: string;
  /** 引擎返回的 tracker 分组 */
  announceList?: string[][];
  /** 补充 tracker 列表 */
  trackers?: string[];
}

/** 判断 URI 是否可用于重新添加 */
export const isReAddUri = (uri: string): boolean => {
  // 统一小写后判断协议前缀
  const text = uri.trim().toLowerCase();
  return (
    text.startsWith('magnet:') ||
    text.startsWith('http://') ||
    text.startsWith('https://') ||
    text.startsWith('ftp://')
  );
};

/** 从磁力链接提取 info hash */
export const extractMagnetInfoHash = (uri: string): string => {
  // 非磁力链接直接返回空
  if (!uri.trim().toLowerCase().startsWith('magnet:')) {
    return '';
  }
  // 匹配 xt=urn:btih 后的哈希值
  const match = uri.match(/[?&]xt=urn:btih:([a-zA-Z0-9]+)/i);
  return match ? match[1].toLowerCase() : '';
};

/** 筛选可重加的 URI 并去重 */
export const filterReAddUris = (uris: string[]): string[] => {
  // 保存过滤后的 URI
  const result: string[] = [];
  uris.forEach((uri) => {
    // 去除空白并跳过不支持的协议
    const text = uri.trim();
    if (!text || !isReAddUri(text)) {
      return;
    }
    // 跳过重复 URI
    if (!result.includes(text)) {
      result.push(text);
    }
  });
  return result;
};

/** 合并任务 URI 与文件 URI */
export const collectReAddUris = (
  taskUris: Array<TaskUriGroup | undefined>,
  files: BtTaskFileLike[] = [],
): string[] => {
  // 收集所有候选 URI
  const uris: string[] = [];
  taskUris.forEach((group) => {
    if (!group) {
      return;
    }
    // 兼容引擎返回平铺或嵌套 URI 结构
    if (Array.isArray(group)) {
      group.forEach((item) => {
        if (item.uri) {
          uris.push(item.uri);
        }
      });
      return;
    }
    if (group.uri) {
      uris.push(group.uri);
    }
  });
  files.forEach((file) => {
    file.uris?.forEach((item) => {
      if (item.uri) {
        uris.push(item.uri);
      }
    });
  });
  return filterReAddUris(uris);
};

/** 校验 info hash 是否为 40 位十六进制或 32 位 Base32 */
export const isValidInfoHash = (infoHash: string): boolean => {
  const value = infoHash.trim();
  return /^[0-9a-f]{40}$/i.test(value) || /^[a-z2-7]{32}$/i.test(value);
};

/** 展平并去重 tracker 地址 */
export const collectTrackerUrls = (
  announceList: string[][] = [],
  trackers: string[] = [],
): string[] => {
  // 汇总引擎分组与补充列表
  const result: string[] = [];
  const append = (uri: string) => {
    const text = uri.trim();
    if (text && !result.includes(text)) {
      result.push(text);
    }
  };
  announceList.forEach((group) => {
    group.forEach(append);
  });
  trackers.forEach(append);
  return result;
};

/** 基于 info hash 与 tracker 重建磁力链接，缺少合法 hash 时返回 null */
export const buildMagnetUri = ({
  infoHash,
  name,
  announceList,
  trackers,
}: BuildMagnetUriParams): string | null => {
  const hash = infoHash.trim();
  if (!isValidInfoHash(hash)) {
    return null;
  }
  // 基础 xt 参数后追加名称与去重 tracker
  const parts = [`xt=urn:btih:${hash}`];
  const displayName = name?.trim();
  if (displayName) {
    parts.push(`dn=${encodeURIComponent(displayName)}`);
  }
  collectTrackerUrls(announceList, trackers).forEach((tracker) => {
    parts.push(`tr=${encodeURIComponent(tracker)}`);
  });
  return `magnet:?${parts.join('&')}`;
};

/** 收集覆盖确认与文件检查所需的任务目标路径 */
export const collectTaskTargetPaths = (task: {
  dir?: string;
  files?: BtTaskFileLike[];
}): string[] => {
  // 优先使用引擎返回的文件绝对路径
  const paths = (task.files ?? [])
    .map((file) => file.path.trim())
    .filter(Boolean);
  if (paths.length > 0) {
    return [...new Set(paths)];
  }
  // 无文件明细时回退到任务目录
  const dir = task.dir?.trim();
  return dir ? [dir] : [];
};

/** 判断是否为 BT 任务 */
export const isBtTask = (task: {
  infoHash?: string;
  bittorrent?: unknown;
}): boolean => Boolean(task.infoHash || task.bittorrent);

/** 校验当前状态是否允许该重加模式 */
export const checkReAddMode = ({
  mode,
  status,
  isBt,
}: ReAddModeCheckParams): void => {
  if (mode === 'retry') {
    // 仅失败或已移除任务允许重试
    if (status !== 'error' && status !== 'removed') {
      throw new Error('仅失败或已移除的任务支持重试');
    }
    return;
  }
  if (mode === 'redownload') {
    // 仅完成或失败任务允许重新下载
    if (status !== 'complete' && status !== 'error') {
      throw new Error('仅已完成或失败的任务支持重新下载');
    }
    return;
  }
  // 重新做种要求任务已完成且为 BT 任务
  if (status !== 'complete' || !isBt) {
    throw new Error('仅已完成的 BT 任务支持重新做种');
  }
};

/** 构建重新添加任务选项（驼峰格式） */
export const buildReAddOptions = ({
  mode,
  originalOptions = {},
  overwrite,
}: BuildReAddOptionsParams): Record<string, string> => {
  // 复制原任务选项并统一转为字符串
  const options: Record<string, string> = {};
  Object.entries(originalOptions).forEach(([key, value]) => {
    if (value === undefined || value === null) {
      return;
    }
    options[key] = Array.isArray(value) ? value.join('\n') : String(value);
  });

  if (mode === 'reseed') {
    // 重新做种不限制分享率与做种时长，并强制校验已有文件
    options.seedRatio = '0';
    options.checkIntegrity = 'true';
    delete options.seedTime;
    delete options['seed-time'];
  }

  if (mode === 'redownload') {
    // 重新下载禁止自动重命名，只有显式确认后才允许覆盖
    options.autoFileRenaming = 'false';
    delete options.allowOverwrite;
    if (overwrite === true) {
      options.allowOverwrite = 'true';
    }
  }

  if (overwrite === true && mode !== 'redownload') {
    // 显式允许覆盖时补充覆盖选项
    options.allowOverwrite = 'true';
  }

  return options;
};

/** 获取文件相对任务目录的路径 */
export const getRelativeTaskPath = (filePath: string, dir: string): string => {
  // 空路径无法映射
  if (!filePath || !dir) {
    return '';
  }
  // 相对路径按任务目录解析
  const source = isAbsolute(filePath) ? resolve(filePath) : resolve(dir, filePath);
  const rel = relative(resolve(dir), source);
  // 目录外路径或同目录不做搬移
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return '';
  }
  return rel;
};
