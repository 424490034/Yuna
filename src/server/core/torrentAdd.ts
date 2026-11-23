import path from 'node:path';
import { lstat } from 'node:fs/promises';
import { HttpError } from './errors';
import { ensureDirectory } from './directoryPolicy';
import { sanitizeOptions } from './optionPolicy';
import { MAX_TORRENT_BYTES, readBase64Payload } from './payload';
import { normalizeUris } from './uriPolicy';
import { Aria2RpcError, type Aria2RpcClient } from './aria2RpcClient';
import {
  loadBtDuplicateCandidates,
  acquireBtInfoHashAdmission,
  formatDuplicateConflict,
  inspectBtDuplicate,
  type TorrentDuplicateConflict,
} from './btDuplicate';
import {
  parseTorrentMetadata,
  type TorrentFileEntry,
} from '../../main/utils/aria2/utils/torrent';
import { parseSelectFileOption } from '../../main/utils/aria2/task/btInfoHash';
import {
  attachBtOutputGid,
  releaseBtOutputReservation,
  reserveBtOutput,
  withBtOutputAdmission,
} from '../../main/utils/aria2/task/btOutputReservation';
import type {
  AddTorrentBufferInput,
  AddTorrentInput,
  AddTorrentResult,
  BtDuplicatePolicy,
  DirectoryPolicy,
} from './types';

/** 种子缓存接口 */
export interface TorrentCache {
  /** 缓存种子 base64 */
  save(infoHash: string, base64: string): void;
  /** 按 info hash 读取种子 base64 */
  find(infoHash: string): string | null;
}

/** 内存种子缓存最大条目数 */
const DEFAULT_TORRENT_CACHE_SIZE = 200;

/**
 * 创建内存种子缓存
 * @param maxEntries 最大条目数
 * @returns 种子缓存
 */
export const createMemoryTorrentCache = (
  maxEntries = DEFAULT_TORRENT_CACHE_SIZE,
): TorrentCache => {
  const entries = new Map<string, string>();
  return {
    save(infoHash: string, base64: string): void {
      const key = infoHash.trim().toLowerCase();
      if (!key || !base64) {
        return;
      }
      if (entries.has(key)) {
        entries.delete(key);
      }
      entries.set(key, base64);
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (!oldest) {
          break;
        }
        entries.delete(oldest);
      }
    },
    find(infoHash: string): string | null {
      const key = infoHash.trim().toLowerCase();
      return key ? (entries.get(key) ?? null) : null;
    },
  };
};

/** 种子添加依赖 */
export interface AddTorrentTaskDeps {
  /** aria2 RPC 客户端 */
  rpc: Aria2RpcClient;
  /** 目录策略 */
  policy: DirectoryPolicy;
  /** 种子缓存 */
  torrentCache: TorrentCache;
  /** 允许的协议 */
  allowedSchemes: string[];
  /** 单次最多任务数 */
  maxTasksPerAdd: number;
}

/**
 * 判断路径是否存在
 * @param target 目标路径
 * @returns 是否存在
 */
const pathExists = async (target: string): Promise<boolean> => {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
};

/**
 * 计算单次种子的输出路径集合
 * @param payloadPath 载荷路径
 * @param multiFile 是否多文件任务
 * @returns 输出路径
 */
const btOutputPaths = (payloadPath: string, multiFile: boolean): string[] =>
  multiFile ? [payloadPath] : [payloadPath, `${payloadPath}.aria2`];

/**
 * 查找已存在的种子输出
 * @param saveDir 保存目录
 * @param name 任务名称
 * @param multiFile 是否多文件任务
 * @returns 冲突路径或空
 */
const findExistingOutputPath = async (
  saveDir: string,
  name: string,
  multiFile: boolean,
): Promise<string> => {
  const payloadPath = path.join(saveDir, name);
  for (const target of btOutputPaths(payloadPath, multiFile)) {
    if (await pathExists(target)) {
      return target;
    }
  }
  return '';
};

/**
 * 规范化种子名称，拒绝路径穿越
 * @param raw 原始名称
 * @returns 安全名称
 */
const normalizeTorrentName = (raw: string): string => {
  const value = raw.trim();
  if (!value || value === '.' || value === '..' || /[\\/]/.test(value)) {
    throw new HttpError(400, 'INVALID_TORRENT_NAME', '种子名称包含非法路径');
  }
  return value;
};

/**
 * 解析任务选择的文件序号
 * @param files 种子文件列表
 * @param options 引擎选项
 * @returns 文件序号列表
 */
const resolveSelectedFiles = (
  files: readonly TorrentFileEntry[],
  options: Record<string, string>,
): number[] => {
  const raw = options['select-file'];
  const parsed = parseSelectFileOption(
    typeof raw === 'string' ? raw : undefined,
  );
  const available = new Set(files.map((file) => file.index));
  const selected = parsed.filter((index) => available.has(index));
  return selected.length > 0
    ? selected
    : files.map((file) => file.index);
};

/**
 * 计算最终保存目录，必要时生成副本目录
 * @param saveDir 基础目录
 * @param name 任务名称
 * @param multiFile 是否多文件任务
 * @param policy 去重策略
 * @returns 最终目录
 */
const resolveTargetDir = async (
  saveDir: string,
  name: string,
  multiFile: boolean,
  policy: BtDuplicatePolicy,
): Promise<string> => {
  const conflict = await findExistingOutputPath(saveDir, name, multiFile);
  if (!conflict) {
    return saveDir;
  }
  if (policy === 'create-copy') {
    for (let index = 1; index <= 50; index += 1) {
      const candidate = path.join(saveDir, `${name} (copy ${index})`);
      if (!(await findExistingOutputPath(candidate, name, multiFile))) {
        return candidate;
      }
    }
    throw new HttpError(
      409,
      'BT_OUTPUT_CONFLICT',
      '无法为种子任务生成可用的副本目录',
    );
  }
  throw new HttpError(
    409,
    'BT_OUTPUT_CONFLICT',
    `目标目录已存在同名文件：${conflict}`,
  );
};

/**
 * 将去重冲突转换为业务错误
 * @param conflict 冲突描述
 * @returns 业务错误
 */
const toConflictError = (conflict: TorrentDuplicateConflict): HttpError =>
  new HttpError(
    409,
    'BT_DUPLICATE_CONFLICT',
    formatDuplicateConflict(conflict),
  );

/**
 * 将引擎异常转换为业务错误
 * @param error 原始异常
 * @returns 业务错误
 */
const toAddError = (error: unknown): HttpError => {
  if (error instanceof HttpError) {
    return error;
  }
  const message =
    error instanceof Error ? error.message : '种子任务添加失败';
  if (/duplicate|already|info hash|infohash/i.test(message)) {
    return new HttpError(409, 'BT_DUPLICATE_CONFLICT', `种子任务冲突：${message}`);
  }
  return new HttpError(502, 'ARIA2_ADD_TORRENT_FAILED', message);
};

/**
 * 解析种子输出名称，禁止路径穿越
 * @param metadataName 种子元数据名称
 * @param requestedName 用户指定名称
 * @param multiFile 是否多文件任务
 * @returns 安全名称
 */
const resolveOutputName = (
  metadataName: string,
  requestedName: string | undefined,
  multiFile: boolean,
): string => {
  if (!requestedName) {
    return normalizeTorrentName(metadataName);
  }
  if (multiFile) {
    throw new HttpError(
      400,
      'INVALID_TORRENT_NAME',
      '多文件种子不支持自定义名称',
    );
  }
  return normalizeTorrentName(requestedName);
};

/**
 * 基于已校验的 base64 添加种子任务
 * @param deps 依赖
 * @param input 添加参数
 * @param base64 种子 base64
 * @returns 添加结果
 */
const addTorrentFromBase64 = async (
  deps: AddTorrentTaskDeps,
  input: Omit<AddTorrentInput, 'torrent' | 'name'> & { name?: string },
  base64: string,
): Promise<AddTorrentResult> => {
  let metadata;
  try {
    metadata = parseTorrentMetadata(base64);
  } catch (error) {
    const message = error instanceof Error ? error.message : '无效的种子文件';
    throw new HttpError(400, 'INVALID_TORRENT', `种子解析失败：${message}`);
  }
  const overrideName = input.name ? normalizeTorrentName(input.name) : '';
  const name = resolveOutputName(metadata.name, overrideName, metadata.multiFile);
  const saveDir = await ensureDirectory(deps.policy, input.dir);
  const options = sanitizeOptions(input.options);
  const selectedFiles = resolveSelectedFiles(metadata.files, options);
  const policy: BtDuplicatePolicy = input.duplicatePolicy ?? 'reuse';
  const extraUris =
    input.uris && input.uris.length > 0
      ? normalizeUris(input.uris, {
          allowedSchemes: deps.allowedSchemes,
          maxTasks: deps.maxTasksPerAdd,
        })
      : [];

  try {
    deps.torrentCache.save(metadata.infoHash, base64);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : '种子持久化失败';
    throw new HttpError(500, 'TORRENT_STORE_FAILED', message);
  }

  const release = await acquireBtInfoHashAdmission(metadata.infoHash);
  try {
    const candidates = await loadBtDuplicateCandidates(
      deps.rpc,
      metadata.infoHash,
    );
    const admission = inspectBtDuplicate(candidates, {
      infoHash: metadata.infoHash,
      saveDir,
      selectedFiles,
      duplicatePolicy: policy,
    });
    if (admission.action === 'conflict') {
      throw toConflictError(admission.conflict);
    }
    if (admission.action === 'reuse') {
      return {
        gids: [admission.gid],
        reused: true,
        infoHash: metadata.infoHash,
      };
    }

    return await withBtOutputAdmission([saveDir], async () => {
      const targetDir = await resolveTargetDir(
        saveDir,
        name,
        metadata.multiFile,
        policy,
      );
      const finalPath = path.join(targetDir, name);
      const reservationId = reserveBtOutput({
        gid: `pending:${metadata.infoHash}`,
        finalPath,
        infoHash: metadata.infoHash,
        multiFile: metadata.multiFile,
      });
      try {
        const engineOptions: Record<string, string | string[]> = {
          ...options,
          dir: targetDir,
        };
        if (overrideName) {
          engineOptions.out = overrideName;
        }
        if (selectedFiles.length > 0) {
          engineOptions['select-file'] = selectedFiles.join(',');
        }
        const gid = await deps.rpc.addTorrent(
          base64,
          extraUris,
          engineOptions,
        );
        if (!gid) {
          throw new Aria2RpcError('aria2 未返回 GID');
        }
        attachBtOutputGid(reservationId, gid);
        return {
          gids: [gid],
          reused: false,
          infoHash: metadata.infoHash,
        };
      } catch (error) {
        throw toAddError(error);
      } finally {
        releaseBtOutputReservation(reservationId);
      }
    });
  } finally {
    release();
  }
};

/**
 * 添加种子任务
 * @param deps 依赖
 * @param input 添加参数
 * @returns 添加结果
 */
export const addTorrentTask = async (
  deps: AddTorrentTaskDeps,
  input: AddTorrentInput,
): Promise<AddTorrentResult> => {
  const base64 = readBase64Payload(input.torrent, {
    field: 'torrent',
    maxBytes: MAX_TORRENT_BYTES,
  });
  return addTorrentFromBase64(deps, input, base64);
};

/**
 * 添加原始种子任务
 * @param deps 依赖
 * @param input 添加参数
 * @returns 添加结果
 */
export const addTorrentBuffer = async (
  deps: AddTorrentTaskDeps,
  input: AddTorrentBufferInput,
): Promise<AddTorrentResult> => {
  if (!Buffer.isBuffer(input.torrent) || input.torrent.length === 0) {
    throw new HttpError(400, 'EMPTY_PAYLOAD', '种子文件不能为空');
  }
  const base64 = input.torrent.toString('base64');
  return addTorrentFromBase64(deps, input, base64);
};
