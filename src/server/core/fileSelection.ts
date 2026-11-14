import { HttpError } from './errors';

/** 单次可选文件数量上限 */
export const MAX_FILE_SELECTION = 10000;

/**
 * 归一化 BT 文件序号：校验正整数、去重并限制数量
 * @param indexes 原始文件序号列表（1-based）
 * @returns 去重后的文件序号
 */
export const normalizeFileIndexes = (indexes: number[]): number[] => {
  if (!Array.isArray(indexes) || indexes.length === 0) {
    throw new HttpError(400, 'INVALID_FILE_INDEXES', '文件序号列表不能为空');
  }

  const seen = new Set<number>();
  const result: number[] = [];
  for (const index of indexes) {
    if (!Number.isInteger(index) || index <= 0) {
      throw new HttpError(
        400,
        'INVALID_FILE_INDEXES',
        '文件序号必须为从 1 开始的正整数',
      );
    }
    if (!seen.has(index)) {
      seen.add(index);
      result.push(index);
    }
  }

  if (result.length > MAX_FILE_SELECTION) {
    throw new HttpError(
      400,
      'INVALID_FILE_INDEXES',
      `文件序号不能超过 ${MAX_FILE_SELECTION} 项`,
    );
  }

  return result;
};
