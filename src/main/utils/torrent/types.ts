import type { Stats } from 'node:fs';

/** 种子来源类型 */
export type TorrentSourceKind = 'file' | 'directory';

/** 单个 Tracker 最大长度 */
export const TORRENT_URL_MAX_LENGTH = 2048;
/** Tracker 与 WebSeed 数量上限 */
export const TORRENT_URL_LIMIT = 64;
/** Comment 最大长度 */
export const TORRENT_COMMENT_MAX = 2048;
/** Source 标记最大长度 */
export const TORRENT_SOURCE_MAX = 256;
/** 分片大小下限 */
export const PIECE_LENGTH_MIN = 16 * 1024;
/** 分片大小上限 */
export const PIECE_LENGTH_MAX = 16 * 1024 * 1024;
/** 种子文件大小上限 */
export const MAX_TORRENT_FILE_SIZE = 16 * 1024 * 1024;
/** 来源条目数量上限 */
export const MAX_SOURCE_ENTRIES = 100_000;

/** 种子创建错误码 */
export type TorrentErrorCode =
  | 'invalid-source'
  | 'symbolic-link'
  | 'unrepresentable-path'
  | 'empty-source'
  | 'source-too-large'
  | 'source-changed'
  | 'invalid-options'
  | 'invalid-piece-length'
  | 'piece-table-too-large'
  | 'too-many-entries'
  | 'file-read-failed';

/** 种子创建错误 */
export class TorrentError extends Error {
  /** 错误码 */
  readonly code: TorrentErrorCode;

  /**
   * 创建种子错误
   * @param code 错误码
   * @param message 错误信息
   */
  constructor(code: TorrentErrorCode, message: string) {
    super(message);
    this.name = 'TorrentError';
    this.code = code;
  }
}

/** 一组创建选项 */
export interface TorrentOptions {
  /** Tracker 列表 */
  trackers: string[];
  /** WebSeed 列表 */
  webSeeds: string[];
  /** 备注 */
  comment?: string;
  /** 私有种子 */
  private: boolean;
  /** 来源标记，写入 info.source */
  source?: string;
  /** 手动分片大小 */
  pieceLength?: number;
}

/** 来源文件快照 */
export interface TorrentSourceFile {
  /** 绝对路径 */
  absolute: string;
  /** 相对种子根目录的路径片段 */
  segments: string[];
  /** 文件状态 */
  stat: Stats;
}

/** 来源目录快照 */
export interface TorrentSourceDirectory {
  /** 绝对路径 */
  absolute: string;
  /** 相对种子根目录的路径片段 */
  segments: string[];
  /** 目录状态 */
  stat: Stats;
}

/** 来源快照 */
export interface TorrentSourceSnapshot {
  /** 种子名称 */
  name: string;
  /** 规范化后的来源绝对路径 */
  sourcePath: string;
  /** 是否目录来源 */
  directory: boolean;
  /** 文件列表，已稳定排序 */
  files: TorrentSourceFile[];
  /** 目录列表 */
  directories: TorrentSourceDirectory[];
  /** 文件总大小 */
  totalSize: number;
}

/** 来源选中快照，用于检测选择后被替换 */
export interface TorrentPickedSource {
  /** 选中的绝对路径 */
  path: string;
  /** 设备号 */
  dev: number;
  /** inode */
  ino: number;
}

/** 创建种子钩子 */
export interface CreateTorrentHooks {
  /** 进度回调 */
  onProgress?: (progress: TorrentProgress) => void;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 用户已选中的来源快照 */
  picked?: TorrentPickedSource;
}

/** 创建种子参数 */
export interface CreateTorrentOptions extends Partial<TorrentOptions> {
  /** 来源绝对路径 */
  sourcePath: string;
  /** 期望来源类型 */
  sourceKind?: TorrentSourceKind;
}

/** 创建进度 */
export interface TorrentProgress {
  /** 已处理字节 */
  processed: number;
  /** 总字节 */
  total: number;
  /** 当前文件相对路径 */
  currentFile: string;
}

/** 创建结果 */
export interface TorrentBuildResult {
  /** 种子文件字节 */
  bytes: Buffer;
  /** info hash */
  infoHash: string;
  /** 种子名称 */
  name: string;
  /** 文件总大小 */
  totalSize: number;
  /** 是否目录来源 */
  directory: boolean;
  /** 文件数量 */
  fileCount: number;
  /** 分片数量 */
  pieceCount: number;
  /** 分片大小 */
  pieceLength: number;
}

/** 创建作业请求 */
export interface TorrentJobRequest {
  /** 来源信息 */
  source: {
    /** 来源绝对路径 */
    path: string;
    /** 来源类型 */
    kind: TorrentSourceKind;
  };
  /** 创建选项 */
  options?: Partial<TorrentOptions>;
  /** 用户已选中的来源快照 */
  picked?: TorrentPickedSource;
}

/** 作业结果摘要 */
export interface TorrentJobResult {
  /** 种子名称 */
  name: string;
  /** info hash */
  infoHash: string;
  /** 文件总大小 */
  totalSize: number;
  /** 是否目录来源 */
  directory: boolean;
  /** 文件数量 */
  fileCount: number;
  /** 分片数量 */
  pieceCount: number;
  /** 分片大小 */
  pieceLength: number;
}

/** 作业状态 */
export type TorrentJobState =
  | 'hashing'
  | 'ready'
  | 'failed'
  | 'cancelled';

/** 作业快照 */
export type TorrentJobSnapshot =
  | {
      /** 作业标识 */
      id: string;
      /** 状态 */
      state: 'hashing';
      /** 进度 */
      progress: TorrentProgress;
    }
  | {
      /** 作业标识 */
      id: string;
      /** 状态 */
      state: 'ready';
      /** 进度 */
      progress: TorrentProgress;
      /** 结果摘要 */
      result: TorrentJobResult;
    }
  | {
      /** 作业标识 */
      id: string;
      /** 状态 */
      state: 'failed';
      /** 进度 */
      progress: TorrentProgress;
      /** 失败原因 */
      error: string;
    }
  | {
      /** 作业标识 */
      id: string;
      /** 状态 */
      state: 'cancelled';
      /** 进度 */
      progress: TorrentProgress;
    };

/** 导出结果 */
export interface TorrentExportResult {
  /** 保存路径 */
  path: string;
  /** 做种状态 */
  seeding: 'not-requested' | 'submitted' | 'failed';
}

/**
 * 判断是否为普通对象
 * @param value 待判断值
 * @returns 是否普通对象
 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 判断分片大小是否合法
 * @param value 分片大小
 * @returns 是否合法
 */
export const isValidPieceLength = (value: number): boolean =>
  Number.isInteger(value) &&
  value >= PIECE_LENGTH_MIN &&
  value <= PIECE_LENGTH_MAX &&
  (value & (value - 1)) === 0;

/**
 * 规范化 Tracker/WebSeed 列表
 * @param value 原始值
 * @param protocols 允许的协议
 * @param field 字段名称
 * @returns 规范化列表
 */
export const normalizeUrlList = (
  value: unknown,
  protocols: readonly string[],
  field: string,
): string[] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new TorrentError('invalid-options', `${field} 必须是数组`);
  }
  if (value.length > TORRENT_URL_LIMIT) {
    throw new TorrentError(
      'invalid-options',
      `${field} 最多 ${TORRENT_URL_LIMIT} 条`,
    );
  }
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.length > TORRENT_URL_MAX_LENGTH) {
      throw new TorrentError('invalid-options', `${field} 第 ${index + 1} 条无效`);
    }
    try {
      const parsed = new URL(item);
      if (!parsed.hostname || !protocols.includes(parsed.protocol)) {
        throw new Error('unsupported protocol');
      }
      return item;
    } catch {
      throw new TorrentError(
        'invalid-options',
        `${field} 第 ${index + 1} 条不是合法地址`,
      );
    }
  });
};

/**
 * 规范化创建选项
 * @param raw 原始选项
 * @returns 规范化后的选项
 */
export const normalizeTorrentOptions = (raw: unknown): TorrentOptions => {
  const record = isRecord(raw) ? raw : {};
  const trackers = normalizeUrlList(
    record.trackers,
    ['http:', 'https:', 'udp:'],
    'Tracker',
  );
  const webSeeds = normalizeUrlList(
    record.webSeeds,
    ['http:', 'https:'],
    'WebSeed',
  );
  let comment: string | undefined;
  if (record.comment !== undefined) {
    if (
      typeof record.comment !== 'string' ||
      record.comment.length > TORRENT_COMMENT_MAX
    ) {
      throw new TorrentError(
        'invalid-options',
        `Comment 长度不能超过 ${TORRENT_COMMENT_MAX}`,
      );
    }
    comment = record.comment;
  }
  let source: string | undefined;
  if (record.source !== undefined) {
    if (
      typeof record.source !== 'string' ||
      record.source.length > TORRENT_SOURCE_MAX
    ) {
      throw new TorrentError(
        'invalid-options',
        `Source 长度不能超过 ${TORRENT_SOURCE_MAX}`,
      );
    }
    source = record.source;
  }
  if (record.private !== undefined && typeof record.private !== 'boolean') {
    throw new TorrentError('invalid-options', 'Private 必须是布尔值');
  }
  const isPrivate = record.private === true;
  if (isPrivate && trackers.length === 0) {
    throw new TorrentError('invalid-options', '私有种子至少需要一个 Tracker');
  }
  let pieceLength: number | undefined;
  if (record.pieceLength !== undefined) {
    if (
      typeof record.pieceLength !== 'number' ||
      !isValidPieceLength(record.pieceLength)
    ) {
      throw new TorrentError(
        'invalid-piece-length',
        `分片大小必须是 ${PIECE_LENGTH_MIN} 到 ${PIECE_LENGTH_MAX} 之间的 2 的幂`,
      );
    }
    pieceLength = record.pieceLength;
  }
  return {
    trackers,
    webSeeds,
    comment,
    private: isPrivate,
    source,
    pieceLength,
  };
};
