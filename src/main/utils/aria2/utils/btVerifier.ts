import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FileHandle } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import type { BtStorageVerification } from '../types/btStorage';
import { parseTorrentDetail } from './btTorrent';
import type { TorrentFileDetail } from './btTorrent';

/** 校验参数 */
export interface VerifyBtFilesParams {
  /** 种子字节 */
  torrent: Buffer;
  /** 单文件为文件路径，多文件为任务根目录 */
  payloadRoot: string;
  /** 选中的文件序号，空表示全部 */
  selectedFiles?: number[];
  /** 取消信号 */
  signal?: AbortSignal;
  /** 进度回调 */
  onProgress?: (checkedPieces: number, totalPieces: number) => void;
}

/** 文件校验状态 */
type VerifyFileStatus = 'valid' | 'missing' | 'invalid' | 'padding';

/** 文件校验上下文 */
interface VerifyFileState {
  /** 种子文件明细 */
  detail: TorrentFileDetail;
  /** 绝对路径 */
  absolute: string;
  /** 文件起始偏移 */
  start: number;
  /** 文件结束偏移 */
  end: number;
  /** 是否选中 */
  selected: boolean;
  /** 校验状态 */
  status: VerifyFileStatus;
  /** 用于展示的相对路径 */
  display: string;
  /** 惰性打开的文件句柄 */
  handle?: FileHandle;
}

/** 分片读取块大小 */
const READ_CHUNK_SIZE = 1024 * 1024;

/** 零字节缓冲区 */
const ZERO_BUFFER = Buffer.alloc(64 * 1024);

/** 检查取消信号 */
const throwIfAborted = (signal?: AbortSignal): void => {
  // 未取消时直接返回
  if (!signal?.aborted) {
    return;
  }
  const reason: unknown = signal.reason;
  throw reason instanceof Error ? reason : new Error('操作已取消');
};

/** 追加示例且最多保留 10 条 */
const pushSample = (list: string[], value: string): void => {
  // 超出示例上限后忽略
  if (list.length < 10 && !list.includes(value)) {
    list.push(value);
  }
};

/** 比较真实路径是否一致 */
const isSamePath = (left: string, right: string): boolean => {
  // Windows 路径忽略大小写
  const normalize = (value: string) =>
    process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value);
  return normalize(left) === normalize(right);
};

/** 按分片大小计算文件绝对偏移 */
const buildFileStates = (
  details: TorrentFileDetail[],
  payloadRoot: string,
  multiFile: boolean,
  selected: Set<number>,
): VerifyFileState[] => {
  // 逐个文件累加偏移
  let cursor = 0;
  return details.map((detail) => {
    const start = cursor;
    cursor += detail.length;
    const display = detail.pathInsideRoot ?? detail.pathComponents.join('/');
    return {
      detail,
      absolute: multiFile
        ? resolve(payloadRoot, detail.pathInsideRoot ?? '')
        : resolve(payloadRoot),
      start,
      end: cursor,
      selected: selected.has(detail.index),
      status: detail.padding ? 'padding' : 'valid',
      display,
    };
  });
};

/** 校验单个文件的存在性与大小 */
const inspectFile = async (
  state: VerifyFileState,
  missingFiles: string[],
  invalidFiles: string[],
): Promise<void> => {
  // 填充文件不要求落盘
  if (state.detail.padding) {
    return;
  }
  let info: Stats;
  try {
    info = await lstat(state.absolute);
  } catch {
    // 选中文件缺失需要记录，未选中文件允许缺失
    if (state.selected) {
      state.status = 'missing';
      pushSample(missingFiles, state.display);
    } else {
      state.status = 'invalid';
    }
    return;
  }
  // 拒绝符号链接与非普通文件
  if (info.isSymbolicLink()) {
    throw new Error(`拒绝符号链接：${state.display}`);
  }
  if (!info.isFile()) {
    throw new Error(`文件类型非法：${state.display}`);
  }
  // 大小不符统一记为损坏，未选中文件也需记录
  if (info.size !== state.detail.length) {
    state.status = 'invalid';
    pushSample(invalidFiles, state.display);
  }
};

/** 打开文件并校验真实路径 */
const ensureHandle = async (state: VerifyFileState): Promise<FileHandle> => {
  // 复用已打开的句柄
  if (state.handle) {
    return state.handle;
  }
  const noFollow =
    typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
  const handle = await open(state.absolute, constants.O_RDONLY | noFollow);
  try {
    const real = await realpath(state.absolute);
    if (!isSamePath(real, state.absolute)) {
      throw new Error(`文件路径发生变化：${state.display}`);
    }
  } catch (err) {
    await handle.close().catch(() => undefined);
    throw err;
  }
  state.handle = handle;
  return handle;
};

/** 更新零字节数据 */
const updateZeros = (hasher: ReturnType<typeof createHash>, length: number): void => {
  // 分块写入零字节
  let remaining = length;
  while (remaining > 0) {
    const size = Math.min(remaining, ZERO_BUFFER.length);
    hasher.update(ZERO_BUFFER.subarray(0, size));
    remaining -= size;
  }
};

/** 计算文件覆盖的分片序号 */
const collectCoveredPieces = (
  states: VerifyFileState[],
  pieceLength: number,
): number[] => {
  // 汇总选中文件覆盖的分片
  const covered = new Set<number>();
  states.forEach((state) => {
    if (!state.selected || state.end <= state.start) {
      return;
    }
    const first = Math.floor(state.start / pieceLength);
    const last = Math.floor((state.end - 1) / pieceLength);
    for (let piece = first; piece <= last; piece += 1) {
      covered.add(piece);
    }
  });
  return Array.from(covered).sort((left, right) => left - right);
};

/** 关闭所有已打开句柄 */
const closeHandles = async (states: VerifyFileState[]): Promise<void> => {
  // 逐个关闭，忽略关闭失败
  for (const state of states) {
    if (state.handle) {
      await state.handle.close().catch(() => undefined);
      state.handle = undefined;
    }
  }
};

/** 校验种子文件 */
export const verifyBtFiles = async (
  params: VerifyBtFilesParams,
): Promise<BtStorageVerification> => {
  const detail = parseTorrentDetail(params.torrent);
  const multiFile = detail.multiFile;
  // 空选择表示全部文件
  const selectedSet = new Set(
    params.selectedFiles && params.selectedFiles.length > 0
      ? params.selectedFiles
      : detail.files.map((file) => file.index),
  );
  // 校验选中序号范围
  selectedSet.forEach((index) => {
    if (!Number.isInteger(index) || index < 0 || index >= detail.files.length) {
      throw new Error('选中文件序号超出范围');
    }
  });
  throwIfAborted(params.signal);
  const states = buildFileStates(detail.files, params.payloadRoot, multiFile, selectedSet);
  const missingFiles: string[] = [];
  const invalidFiles: string[] = [];
  // 预先检查所有文件的存在性与大小
  for (const state of states) {
    throwIfAborted(params.signal);
    await inspectFile(state, missingFiles, invalidFiles);
  }
  const coveredPieces = collectCoveredPieces(states, detail.pieceLength);
  const totalPieces = coveredPieces.length;
  let checkedPieces = 0;
  let validPieces = 0;
  try {
    for (const piece of coveredPieces) {
      throwIfAborted(params.signal);
      const pieceStart = piece * detail.pieceLength;
      const pieceEnd = Math.min(pieceStart + detail.pieceLength, detail.totalLength);
      const hasher = createHash('sha1');
      let pieceValid = true;
      for (const state of states) {
        const from = Math.max(pieceStart, state.start);
        const to = Math.min(pieceEnd, state.end);
        if (to <= from) {
          continue;
        }
        if (state.detail.padding) {
          updateZeros(hasher, to - from);
          continue;
        }
        if (state.status !== 'valid') {
          pieceValid = false;
          break;
        }
        const handle = await ensureHandle(state);
        let position = from - state.start;
        let remaining = to - from;
        while (remaining > 0) {
          throwIfAborted(params.signal);
          const size = Math.min(remaining, READ_CHUNK_SIZE);
          const buffer = Buffer.allocUnsafe(size);
          const { bytesRead } = await handle.read(buffer, 0, size, position);
          if (bytesRead <= 0) {
            pieceValid = false;
            break;
          }
          hasher.update(buffer.subarray(0, bytesRead));
          position += bytesRead;
          remaining -= bytesRead;
        }
        if (!pieceValid) {
          break;
        }
      }
      const hashValid =
        pieceValid &&
        hasher
          .digest()
          .equals(detail.pieces.subarray(piece * 20, piece * 20 + 20));
      if (hashValid) {
        validPieces += 1;
      } else if (pieceValid) {
        // 分片哈希不匹配时记录覆盖该分片的选中文件
        states.forEach((state) => {
          if (
            state.selected &&
            !state.detail.padding &&
            state.end > pieceStart &&
            state.start < pieceEnd
          ) {
            pushSample(invalidFiles, state.display);
          }
        });
      }
      checkedPieces += 1;
      params.onProgress?.(checkedPieces, totalPieces);
    }
  } finally {
    await closeHandles(states);
  }
  return {
    complete:
      validPieces === coveredPieces.length &&
      missingFiles.length === 0 &&
      invalidFiles.length === 0,
    checkedPieces,
    totalPieces,
    validPieces,
    missingFiles,
    invalidFiles,
  };
};
