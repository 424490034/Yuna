import { createHash } from 'node:crypto';

/** 分片大小建议阈值 */
const PIECE_SUGGESTIONS: ReadonlyArray<{ limit: number; size: number }> = [
  { limit: 64 * 1024 ** 2, size: 32 * 1024 },
  { limit: 512 * 1024 ** 2, size: 128 * 1024 },
  { limit: 2 * 1024 ** 3, size: 512 * 1024 },
  { limit: 8 * 1024 ** 3, size: 2 * 1024 ** 2 },
];

/**
 * 根据总大小推荐分片大小
 * @param totalSize 总字节数
 * @returns 推荐分片大小
 */
export const suggestPieceLength = (totalSize: number): number => {
  const matched = PIECE_SUGGESTIONS.find((item) => totalSize <= item.limit);
  return matched ? matched.size : 8 * 1024 ** 2;
};

/**
 * 计算指定大小的分片数量
 * @param totalSize 总字节数
 * @param pieceLength 分片大小
 * @returns 分片数量
 */
export const countPieces = (totalSize: number, pieceLength: number): number =>
  Math.ceil(totalSize / pieceLength);

/**
 * 分片哈希器
 * 按固定长度累积 SHA-1，跨文件保持同一分片
 */
export class PieceHasher {
  /** 分片大小 */
  private readonly pieceLength: number;
  /** 分片哈希表 */
  private readonly pieces: Buffer;
  /** 当前分片哈希 */
  private hash = createHash('sha1');
  /** 当前分片已填充字节 */
  private filled = 0;
  /** 已完成分片数 */
  private index = 0;
  /** 是否已结束 */
  private finished = false;

  /**
   * 创建分片哈希器
   * @param pieceLength 分片大小
   * @param pieceCount 预计分片数量
   */
  constructor(pieceLength: number, pieceCount: number) {
    this.pieceLength = pieceLength;
    this.pieces = Buffer.alloc(pieceCount * 20);
  }

  /**
   * 完成当前分片
   */
  private finishPiece = (): void => {
    if (this.index >= this.pieces.length / 20) {
      throw new Error('分片数量超出预期');
    }
    this.hash.digest().copy(this.pieces, this.index * 20);
    this.index += 1;
    this.hash = createHash('sha1');
    this.filled = 0;
  };

  /**
   * 追加数据
   * @param chunk 数据块
   */
  update = (chunk: Uint8Array): void => {
    if (this.finished) {
      throw new Error('分片哈希已结束');
    }
    let offset = 0;
    while (offset < chunk.length) {
      const length = Math.min(this.pieceLength - this.filled, chunk.length - offset);
      this.hash.update(chunk.subarray(offset, offset + length));
      this.filled += length;
      offset += length;
      if (this.filled === this.pieceLength) {
        this.finishPiece();
      }
    }
  };

  /**
   * 结束并返回分片哈希表
   * @returns 分片哈希表
   */
  finish = (): Buffer => {
    if (!this.finished) {
      if (this.filled > 0) {
        this.finishPiece();
      }
      this.finished = true;
    }
    return this.pieces;
  };

  /**
   * 获取已完成分片数量
   * @returns 分片数量
   */
  get count(): number {
    return this.index;
  }
}
