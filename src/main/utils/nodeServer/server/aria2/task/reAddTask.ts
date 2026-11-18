import { existsSync } from 'node:fs';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { getAria2TorrentStore } from '../../../../aria2/storage/Aria2TorrentStore';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { formatOptionsForEngine } from '../../../../aria2/utils';
import {
  buildReAddOptions,
  checkReAddMode,
  collectReAddUris,
  collectTaskTargetPaths,
  isBtTask,
} from '../../../../aria2/utils/btTask';

/** 核心请求头名称 */
const CORE_HEADER_NAMES = new Set([
  'user-agent',
  'referer',
  'cookie',
  'authorization',
]);

/**
 * 重新添加任务覆盖参数
 * 传入空字符串表示清除原选项，未传字段保留原值
 */
export interface ReAddTaskOverrides {
  /** 替换后的任务 URI，仅对非 BT 任务生效 */
  uris?: string[];
  /** 下载目录 */
  dir?: string;
  /** 输出文件名 */
  out?: string;
  /** 分片连接数 */
  split?: number;
  /** User-Agent */
  userAgent?: string;
  /** Referer */
  referer?: string;
  /** 代理地址 */
  allProxy?: string;
  /** Cookie */
  cookie?: string;
  /** Authorization */
  authorization?: string;
  /** 自定义请求头 */
  headers?: string[];
}

/** 应用覆盖参数的入参 */
export interface ApplyReAddOverridesParams {
  /** 引擎格式选项 */
  options: Record<string, string>;
  /** 现有任务 URI */
  uris: string[];
  /** 覆盖参数 */
  overrides?: ReAddTaskOverrides;
  /** 是否为 BT 任务 */
  isBt: boolean;
}

/** 应用覆盖参数的结果 */
export interface ApplyReAddOverridesResult {
  /** 应用后的选项 */
  options: Record<string, string>;
  /** 应用后的 URI */
  uris: string[];
}

/**
 * 重新添加任务请求
 */
export interface ReAddTaskRequest {
  /** 原任务 GID */
  gid: string;
  /** 重加模式 */
  mode: 'retry' | 'redownload' | 'reseed';
  /** 是否允许覆盖已有文件 */
  overwrite?: boolean;
  /** 覆盖参数 */
  overrides?: ReAddTaskOverrides;
}

/**
 * 重新添加任务响应
 */
export interface ReAddTaskResponse {
  /** 新任务 GID */
  gid: string;
  /** 新任务来源 */
  source: 'torrent' | 'uri';
}

/** 重新添加任务所需的任务状态 */
interface ReAddTaskStatus {
  /** 任务状态 */
  status: string;
  /** 下载目录 */
  dir: string;
  /** 种子 info hash */
  infoHash?: string;
  /** 文件列表 */
  files?: Array<{
    path: string;
    uris?: Array<{ uri?: string }>;
  }>;
  /** BT 元数据 */
  bittorrent?: unknown;
  /** 错误码 */
  errorCode?: string;
  /** 错误信息 */
  errorMessage?: string;
}

type ReAddTaskProps = LogicFuncProps<ReAddTaskRequest, ReAddTaskResponse>;

/**
 * 重新下载覆盖保护
 * 未显式确认覆盖时，目标文件已存在则拒绝重新下载
 * @param task 原任务状态
 * @param overwrite 是否显式确认覆盖
 */
const assertRedownloadTargetAvailable = (
  task: ReAddTaskStatus,
  overwrite: boolean,
): void => {
  if (overwrite) {
    return;
  }
  const existing = collectTaskTargetPaths(task).filter((target) =>
    existsSync(target),
  );
  if (existing.length > 0) {
    throw new Error(`目标文件已存在，需确认覆盖后重新下载：${existing[0]}`);
  }
};

/**
 * 移除旧任务
 * @param client 引擎客户端
 * @param gid 任务 GID
 * @param status 任务状态
 */
const removeOldTask = async (
  client: NonNullable<typeof Aria2Application.engineClient>,
  gid: string,
  status: string,
): Promise<void> => {
  // 完成、失败和已移除任务从结果记录中清空
  if (status === 'complete' || status === 'error' || status === 'removed') {
    await client.removeTaskResult(gid);
    return;
  }
  // 进行中任务优先移除，失败时强制移除
  try {
    await client.removeTask({ gid });
  } catch {
    await client.forceRemoveTask({ gid });
  }
};

/**
 * 读取请求头名称
 * @param line 请求头行
 * @returns 小写请求头名称
 */
const readHeaderName = (line: string): string =>
  line.split(':')[0]?.trim().toLowerCase() ?? '';

/**
 * 拆分为规范化请求头行
 * @param value 原始 header 选项
 * @returns 去空后的请求头行
 */
const splitHeaderLines = (value: string | undefined): string[] =>
  value
    ? value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    : [];

/**
 * 应用文本选项，空字符串删除原选项
 * @param options 引擎选项
 * @param key 选项键
 * @param value 覆盖值
 */
const applyTextOption = (
  options: Record<string, string>,
  key: string,
  value: string | undefined,
): void => {
  if (value === undefined) {
    return;
  }
  const text = value.trim();
  if (text) {
    options[key] = text;
    return;
  }
  delete options[key];
};

/**
 * 合并请求头覆盖
 * 覆盖同名头、保留未覆盖头，空值删除且不产生空行
 * @param headers 现有请求头行
 * @param overrides 覆盖参数
 * @returns 合并后的请求头行
 */
const mergeHeaderLines = (
  headers: string[],
  overrides: ReAddTaskOverrides,
): string[] => {
  // 自定义头列表提供时先清空既有自定义头，仅保留核心头
  const base =
    overrides.headers === undefined
      ? [...headers]
      : headers.filter((line) =>
          CORE_HEADER_NAMES.has(readHeaderName(line)),
        );
  const result = [...base];

  // 删除指定名称的请求头
  const removeHeader = (name: string): void => {
    const key = name.trim().toLowerCase();
    for (let i = result.length - 1; i >= 0; i -= 1) {
      if (readHeaderName(result[i]) === key) {
        result.splice(i, 1);
      }
    }
  };

  // 按名称写入或删除请求头
  const writeHeader = (name: string, value: string): void => {
    removeHeader(name);
    const text = value.trim();
    if (text) {
      result.push(`${name.trim()}: ${text}`);
    }
  };

  // 自定义头逐行覆盖同名头
  overrides.headers?.forEach((line) => {
    const separator = line.indexOf(':');
    const name = separator >= 0 ? line.slice(0, separator).trim() : '';
    if (!name) {
      return;
    }
    writeHeader(name, line.slice(separator + 1));
  });

  // UA 与 Referer 通过独立选项设置，移除同名头避免重复
  if (overrides.userAgent !== undefined) {
    removeHeader('user-agent');
  }
  if (overrides.referer !== undefined) {
    removeHeader('referer');
  }

  // Cookie 与 Authorization 覆盖同名核心头
  if (overrides.cookie !== undefined) {
    writeHeader('Cookie', overrides.cookie);
  }
  if (overrides.authorization !== undefined) {
    writeHeader('Authorization', overrides.authorization);
  }

  return result;
};

/**
 * 应用重新添加覆盖参数
 * 覆盖或清除选项、合并请求头，并按任务类型决定是否替换 URI
 * @param params 覆盖参数
 * @returns 应用后的选项与 URI
 */
export const applyReAddOverrides = ({
  options,
  uris,
  overrides,
  isBt,
}: ApplyReAddOverridesParams): ApplyReAddOverridesResult => {
  // 复制入参，避免修改调用方对象
  const nextOptions: Record<string, string> = { ...options };
  const nextUris = [...uris];
  if (!overrides) {
    return { options: nextOptions, uris: nextUris };
  }

  // 文本选项覆盖，空字符串表示清除
  applyTextOption(nextOptions, 'dir', overrides.dir);
  applyTextOption(nextOptions, 'out', overrides.out);
  applyTextOption(nextOptions, 'user-agent', overrides.userAgent);
  applyTextOption(nextOptions, 'referer', overrides.referer);
  applyTextOption(nextOptions, 'all-proxy', overrides.allProxy);

  // 分片数仅接受正整数，其余保留原值
  if (
    typeof overrides.split === 'number' &&
    Number.isFinite(overrides.split) &&
    overrides.split > 0
  ) {
    nextOptions.split = String(Math.floor(overrides.split));
  }

  // 合并请求头，无有效头时删除 header 选项
  const headerLines = mergeHeaderLines(
    splitHeaderLines(nextOptions.header),
    overrides,
  );
  if (headerLines.length > 0) {
    nextOptions.header = headerLines.join('\n');
  } else {
    delete nextOptions.header;
  }

  // BT 任务继续使用种子元数据，忽略 URI 覆盖
  if (!isBt && overrides.uris) {
    const replacement = overrides.uris
      .map((uri) => uri.trim())
      .filter(Boolean);
    if (replacement.length > 0) {
      nextUris.splice(0, nextUris.length, ...replacement);
    }
  }

  return { options: nextOptions, uris: nextUris };
};

/**
 * 重新添加任务核心逻辑
 * 按重加模式读取种子或 URI，新任务成功后再移除旧任务
 * @param input 重加请求参数
 * @returns 新任务 GID 与来源
 */
export async function reAddTaskCore({
  gid,
  mode,
  overwrite,
  overrides,
}: ReAddTaskRequest): Promise<ReAddTaskResponse> {
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }
  if (!['retry', 'redownload', 'reseed'].includes(mode)) {
    throw new Error('不支持的任务重加模式');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 重新添加任务:', { gid, mode });

  // 读取任务状态与原始选项
  const task = (await client.fetchTaskItem({
    gid,
    keys: [
      'status',
      'dir',
      'infoHash',
      'files',
      'bittorrent',
      'errorCode',
      'errorMessage',
    ],
  })) as ReAddTaskStatus | undefined;
  if (!task) {
    throw new Error('未找到任务');
  }

  // 校验模式与当前状态是否匹配
  const isBt = isBtTask(task);
  checkReAddMode({ mode, status: task.status, isBt });

  // 重新下载默认先检查目标文件，未显式确认覆盖时禁止静默覆盖
  if (mode === 'redownload') {
    assertRedownloadTargetAvailable(task, overwrite === true);
  }

  // 读取原任务选项并生成重加选项
  const originalOptions = (await client.getOption({ gid })) as
    | Record<string, unknown>
    | undefined;
  const baseOptions = formatOptionsForEngine(
    buildReAddOptions({ mode, originalOptions, overwrite }),
  );
  if (task.dir) {
    baseOptions.dir = task.dir;
  }
  // 先应用选项与请求头覆盖，URI 覆盖在读取链接后再处理
  const options = applyReAddOverrides({
    options: baseOptions,
    uris: [],
    overrides,
    isBt,
  }).options;

  // 优先读取缓存种子或任务目录中的种子
  const infoHash = task.infoHash ?? '';
  const torrent = infoHash
    ? getAria2TorrentStore().find(infoHash, [task.dir])
    : null;

  let newGid = '';
  let source: ReAddTaskResponse['source'];

  if (torrent) {
    // 种子可用时按 BT 任务重新添加
    newGid = await client.addTorrent({
      torrent: torrent.toString('base64'),
      options,
    });
    source = 'torrent';
  } else {
    // 回退到任务 URI 与文件 URI，完成任务后引擎可能已清理 URI
    let taskUris: Array<Array<{ uri?: string }>> = [];
    try {
      taskUris =
        ((await client.getTaskUris({ gid })) as
          | Array<Array<{ uri?: string }>>
          | undefined) ?? [];
    } catch (err) {
      aria2Logger.warn('[Aria2-Server] 读取任务 URI 失败:', (err as Error).message);
    }
    const cachedUris = getAria2HistoryStore().queryTaskUris(gid);
    const collectedUris = collectReAddUris(taskUris, task.files ?? []);
    cachedUris.forEach((uri) => {
      if (!collectedUris.includes(uri)) {
        collectedUris.push(uri);
      }
    });
    // 非 BT 任务允许替换 URI，BT 任务继续使用种子元数据
    const uris = applyReAddOverrides({
      options,
      uris: collectedUris,
      overrides,
      isBt,
    }).uris;
    if (uris.length === 0) {
      if (isBt) {
        throw new Error('缺少种子元数据，无法重新添加任务');
      }
      throw new Error('未找到可用的下载链接，无法重新添加任务');
    }
    // 多镜像单文件任务一次性提交，避免被拆成多个重复任务
    if (uris.length > 1 && (task.files?.length ?? 0) <= 1) {
      const gid = (await client.call('addUri', uris, options)) as unknown;
      if (typeof gid !== 'string' || !gid) {
        throw new Error('重新添加任务未返回有效 GID');
      }
      newGid = gid;
    } else {
      const gids = await client.addUri({ uris, options });
      newGid = gids[0] ?? '';
    }
    if (!newGid) {
      throw new Error('重新添加任务未返回有效 GID');
    }
    source = 'uri';
  }

  // 新任务添加成功后再移除旧任务，移除失败不影响返回
  try {
    await removeOldTask(client, gid, task.status);
  } catch (err) {
    aria2Logger.warn('[Aria2-Server] 移除旧任务失败:', (err as Error).message);
  }

  aria2Logger.info('[Aria2-Server] 重新添加任务成功:', {
    gid: newGid,
    source,
  });

  return { gid: newGid, source };
}

/**
 * 重新添加任务路由处理器
 * @param props 路由请求上下文
 * @returns 新任务 GID 与来源
 */
export default async function reAddTask({
  requestBody,
}: ReAddTaskProps): Promise<ReAddTaskResponse> {
  return reAddTaskCore(requestBody.body);
}
