/** BT 文件能力声明 */
export interface BtFileCapabilities {
  /** 是否支持按文件选择 */
  selection: boolean;
  /** 是否支持跳过未选中文件 */
  skip: boolean;
  /** 是否支持逐文件优先级 */
  priority: boolean;
  /** 是否支持重新校验 */
  verification: boolean;
}

/**
 * aria2 仅支持 select-file 选择/跳过文件
 * 没有逐文件优先级语义，能力声明必须保持 false
 */
export const BT_FILE_CAPABILITIES: BtFileCapabilities = {
  selection: true,
  skip: true,
  priority: false,
  verification: true,
};

/** 逐文件优先级不受支持的错误码 */
export const BT_FILE_PRIORITY_UNSUPPORTED = 'BT_FILE_PRIORITY_UNSUPPORTED';

/** 逐文件优先级不受支持的错误 */
export class BtFilePriorityUnsupportedError extends Error {
  /** 稳定错误码 */
  readonly code = BT_FILE_PRIORITY_UNSUPPORTED;

  constructor() {
    super('aria2 不支持逐文件优先级，仅支持按文件选择或跳过');
    this.name = 'BtFilePriorityUnsupportedError';
  }
}

/**
 * 校验文件优先级请求
 * 仅接受 normal，其他优先级明确拒绝而不是降级伪造
 * @param value 优先级值
 */
export const assertBtFilePriority = (value: string | undefined): void => {
  if (value === undefined || value === '' || value === 'normal') {
    return;
  }
  throw new BtFilePriorityUnsupportedError();
};

/**
 * 判断任务状态是否允许调整文件选择
 * @param status 任务状态
 * @returns 是否允许
 */
export const isBtFileSelectionStatusAllowed = (status: string): boolean =>
  status === 'active' || status === 'waiting' || status === 'paused';

/**
 * 严格解析 aria2 select-file 表达式
 * 支持逗号分隔的正整数与闭区间，非法片段直接拒绝
 * @param value 表达式原文
 * @returns 去重并升序排列的正整数序号
 */
export const parseFileSelectionExpression = (value: string): number[] => {
  const parts = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new Error('文件选择不能为空');
  }
  const result = new Set<number>();
  for (const part of parts) {
    const range = part.match(/^(\d+)-(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start < 1 || end < start) {
        throw new Error(`文件序号区间非法：${part}`);
      }
      for (let index = start; index <= end; index += 1) {
        result.add(index);
      }
      continue;
    }
    if (!/^\d+$/.test(part)) {
      throw new Error(`文件序号非法：${part}`);
    }
    const single = Number(part);
    if (!Number.isSafeInteger(single) || single < 1) {
      throw new Error(`文件序号非法：${part}`);
    }
    result.add(single);
  }
  return [...result].sort((left, right) => left - right);
};

/**
 * 校验文件序号不超过任务文件数量
 * @param indexes 文件序号
 * @param fileCount 任务文件数量
 */
export const assertFileSelectionWithinRange = (
  indexes: readonly number[],
  fileCount: number,
): void => {
  if (fileCount <= 0) {
    throw new Error('任务文件列表尚未就绪');
  }
  const overflow = indexes.find((index) => index > fileCount);
  if (overflow !== undefined) {
    throw new Error(`文件序号超出范围：${overflow}，任务共有 ${fileCount} 个文件`);
  }
};

/**
 * 判断任务是否为 BT 任务
 * @param task 任务信息
 * @returns 是否 BT 任务
 */
export const isBtFileTask = (task: {
  infoHash?: string;
  bittorrent?: unknown;
}): boolean => Boolean(task.infoHash || task.bittorrent);
