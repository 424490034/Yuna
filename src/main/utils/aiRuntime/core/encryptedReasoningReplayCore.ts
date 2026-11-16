/**
 * 加密推理回放（Responses 传输等价核）
 *
 * 口径：
 * - 只识别带服务端密文的 reasoning 输入项（encrypted_content 字符串）；
 * - 服务端拒绝既有密文（换密钥 / 换凭证 / 过期 / 无法校验）时，整轮剔除密文重试一次；
 * - 文本、工具调用与工具结果保持不变；
 * - 重试结论带明确分类，便于观测与断言。
 */

/** 加密推理输入项的最小形状 */
export interface EncryptedReasoningItem {
  /** 项类型 */
  type?: unknown;
  /** 服务端密文 */
  encrypted_content?: unknown;
  /** 项 id（用于登记陈旧密文） */
  id?: unknown;
}

/** 重试决策 */
export interface EncryptedReasoningRetryDecision {
  /** 是否重试 */
  retry: boolean;
  /** 分类：refused / aborted / already-retried / not-refusal / no-encrypted-replay */
  reason: string;
}

/** 剔除密文结果 */
export interface StripEncryptedReasoningResult<T> {
  /** 剔除后的输入 */
  input: T;
  /** 被剔除的密文项数量 */
  droppedCount: number;
}

/** 判断单个输入项是否携带加密推理密文 */
export function isEncryptedReasoningItem(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return false;
  }
  const record = item as EncryptedReasoningItem;
  return record.type === 'reasoning' && typeof record.encrypted_content === 'string';
}

/** 判断请求输入是否回放了任意加密推理密文 */
export function inputReplaysEncryptedReasoning(input: unknown): boolean {
  return Array.isArray(input) && input.some((item) => isEncryptedReasoningItem(item));
}

/** 从错误对象读取字符串字段 */
function readErrorString(error: unknown, key: string): string | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const value = (error as Record<string, unknown>)[key];
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * 判断是否为服务端拒绝既有加密推理密文的错误
 *
 * 兼容结构化错误码（invalid_encrypted_content / errorCode）与文案形态，
 * 文案匹配覆盖换密钥、过期、无法校验三类拒绝原因。
 */
export function isRefusedEncryptedReasoningError(error: unknown): boolean {
  if (typeof error === 'string') {
    return /encrypted[ _]content\b.*?\b(?:was not issued to this caller|has expired|could not be verified)/i.test(
      error,
    );
  }
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = readErrorString(error, 'code');
  const errorCode = readErrorString(error, 'errorCode');
  if (code === 'invalid_encrypted_content' || errorCode === 'invalid_encrypted_content') {
    return true;
  }
  const message = readErrorString(error, 'message');
  return message !== undefined && isRefusedEncryptedReasoningError(message);
}

/**
 * 计算本轮是否应剔除密文并重试
 *
 * @param input 请求输入与重试上下文
 * @returns 重试决策（带明确分类）
 */
export function resolveEncryptedReasoningRetryDecision(input: {
  /** 服务端错误 */
  error: unknown;
  /** 请求输入 */
  input: unknown;
  /** 是否已被调用方取消 */
  aborted?: boolean;
  /** 本轮是否已重试过 */
  alreadyRetried?: boolean;
}): EncryptedReasoningRetryDecision {
  if (input.aborted === true) {
    return { retry: false, reason: 'aborted' };
  }
  if (input.alreadyRetried === true) {
    return { retry: false, reason: 'already-retried' };
  }
  if (!isRefusedEncryptedReasoningError(input.error)) {
    return { retry: false, reason: 'not-refusal' };
  }
  if (!inputReplaysEncryptedReasoning(input.input)) {
    return { retry: false, reason: 'no-encrypted-replay' };
  }
  return { retry: true, reason: 'refused' };
}

/**
 * 从输入中剔除所有加密推理密文项，保留其余项顺序
 *
 * @param input 输入项数组
 * @returns 剔除结果
 */
export function stripEncryptedReasoningFromInput<T>(input: T): StripEncryptedReasoningResult<T> {
  if (!Array.isArray(input)) {
    return { input, droppedCount: 0 };
  }
  let droppedCount = 0;
  const next = input.filter((item) => {
    if (isEncryptedReasoningItem(item)) {
      droppedCount += 1;
      return false;
    }
    return true;
  });
  return { input: next as unknown as T, droppedCount };
}

/** 陈旧密文标识（项 id + 密文摘要） */
export interface StaleEncryptedReasoningRegistry {
  /** 登记本轮请求中包含的密文项 */
  remember(input: unknown): number;
  /** 判断单个输入项是否命中已拒绝的密文 */
  isStale(item: unknown): boolean;
  /** 判断输入是否命中任意已拒绝的密文 */
  hasStale(input: unknown): boolean;
  /** 剔除命中已拒绝密文的输入项 */
  strip(input: unknown): StripEncryptedReasoningResult<unknown>;
  /** 清空登记 */
  clear(): void;
}

/** 生成密文标识 */
function staleKeyOf(item: EncryptedReasoningItem): string {
  const blob = typeof item.encrypted_content === 'string' ? item.encrypted_content : '';
  const id = typeof item.id === 'string' ? item.id : '';
  return `${id}\u0000${blob}`;
}

/**
 * 创建陈旧密文登记表
 *
 * 服务端拒绝过的密文在同一进程内不再回放，避免后续轮次反复触发同一拒绝。
 *
 * @returns 登记表
 */
export function createStaleEncryptedReasoningRegistry(): StaleEncryptedReasoningRegistry {
  const stale = new Set<string>();

  /** 收集输入中的密文标识 */
  const collect = (input: unknown): string[] => {
    if (!Array.isArray(input)) {
      return [];
    }
    return input
      .filter((item) => isEncryptedReasoningItem(item))
      .map((item) => staleKeyOf(item as EncryptedReasoningItem));
  };

  /** 判断单个项是否命中陈旧密文 */
  const isStaleItem = (item: unknown): boolean => {
    if (!isEncryptedReasoningItem(item)) {
      return false;
    }
    return stale.has(staleKeyOf(item as EncryptedReasoningItem));
  };

  return {
    /** 登记本轮请求中的密文项 */
    remember(input: unknown): number {
      const keys = collect(input);
      for (const key of keys) {
        stale.add(key);
      }
      return keys.length;
    },
    /** 判断单个输入项是否命中 */
    isStale: isStaleItem,
    /** 判断输入是否命中任意陈旧密文 */
    hasStale(input: unknown): boolean {
      return collect(input).some((key) => stale.has(key));
    },
    /** 剔除陈旧密文项 */
    strip(input: unknown): StripEncryptedReasoningResult<unknown> {
      if (!Array.isArray(input)) {
        return { input, droppedCount: 0 };
      }
      let droppedCount = 0;
      const next = input.filter((item) => {
        if (isStaleItem(item)) {
          droppedCount += 1;
          return false;
        }
        return true;
      });
      return { input: next, droppedCount };
    },
    /** 清空登记 */
    clear(): void {
      stale.clear();
    },
  };
}
