import fsp from 'node:fs/promises';
import path from 'node:path';

/** 发布者信任文件名 */
export const PUBLISHER_TRUST_FILENAME = 'publisher-trust.json';

/** 单个插件的发布者签名状态 */
export interface PublisherSignerState {
  /** 签名密钥标识 */
  signerKeyId: string;
  /** 记录时版本 */
  version: string;
  /** 记录时间 */
  updatedAt: number;
}

/** 发布者信任状态 */
export interface PublisherTrustState {
  /** 状态版本 */
  version: 1;
  /** 插件签名记录 */
  plugins: Record<string, PublisherSignerState>;
}

/** 签名者变化结果 */
export type PublisherSignerTransition =
  | { status: 'unavailable' }
  | { status: 'first-seen'; signerKeyId: string }
  | { status: 'unchanged'; signerKeyId: string }
  | { status: 'changed'; from: string; to: string };

/** 创建空信任状态 */
export const createEmptyPublisherTrustState = (): PublisherTrustState => ({
  version: 1,
  plugins: {},
});

/** 判断是否为对象 */
const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

/** 解析信任状态 */
const parsePublisherTrustState = (value: unknown): PublisherTrustState => {
  const record = asRecord(value);
  if (!record || !asRecord(record.plugins)) {
    return createEmptyPublisherTrustState();
  }
  const plugins: Record<string, PublisherSignerState> = {};
  Object.entries(record.plugins as Record<string, unknown>).forEach(
    ([id, item]) => {
      const entry = asRecord(item);
      if (
        entry &&
        typeof entry.signerKeyId === 'string' &&
        entry.signerKeyId.length > 0 &&
        typeof entry.version === 'string'
      ) {
        plugins[id] = {
          signerKeyId: entry.signerKeyId,
          version: entry.version,
          updatedAt:
            typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
        };
      }
    },
  );
  return { version: 1, plugins };
};

/**
 * 评估发布方签名者变化
 * @param previous 上一次记录
 * @param nextSignerKeyId 本次声明的签名者
 * @returns 变化结果
 */
export const evaluatePublisherSigner = (
  previous: PublisherSignerState | undefined,
  nextSignerKeyId: string | undefined,
): PublisherSignerTransition => {
  if (!nextSignerKeyId) {
    return { status: 'unavailable' };
  }
  if (!previous) {
    return { status: 'first-seen', signerKeyId: nextSignerKeyId };
  }
  if (previous.signerKeyId === nextSignerKeyId) {
    return { status: 'unchanged', signerKeyId: nextSignerKeyId };
  }
  return {
    status: 'changed',
    from: previous.signerKeyId,
    to: nextSignerKeyId,
  };
};

/**
 * 评估索引签名者变化
 * @param previousKeyId 上一次索引签名密钥
 * @param nextKeyId 本次索引签名密钥
 * @returns 变化结果
 */
export const evaluateIndexSigner = (
  previousKeyId: string | null | undefined,
  nextKeyId: string | null | undefined,
): PublisherSignerTransition => {
  if (!nextKeyId) {
    return { status: 'unavailable' };
  }
  if (!previousKeyId) {
    return { status: 'first-seen', signerKeyId: nextKeyId };
  }
  if (previousKeyId === nextKeyId) {
    return { status: 'unchanged', signerKeyId: nextKeyId };
  }
  return { status: 'changed', from: previousKeyId, to: nextKeyId };
};

/** 解析信任文件路径 */
export const resolvePublisherTrustPath = (baseDir: string): string =>
  path.join(baseDir, PUBLISHER_TRUST_FILENAME);

/** 发布者信任存储 */
export interface PublisherTrustStore {
  /** 读取状态 */
  load(): PublisherTrustState;
  /** 写入状态 */
  save(state: PublisherTrustState): Promise<void>;
}

/** 创建发布者信任存储 */
export const createPublisherTrustStore = (
  baseDir: string,
): PublisherTrustStore => {
  const filePath = resolvePublisherTrustPath(baseDir);
  let cached: PublisherTrustState | null = null;
  return {
    load(): PublisherTrustState {
      return cached ?? createEmptyPublisherTrustState();
    },
    async save(state: PublisherTrustState): Promise<void> {
      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      const temporaryPath = `${filePath}.tmp`;
      await fsp.writeFile(temporaryPath, JSON.stringify(state), 'utf8');
      await fsp.rename(temporaryPath, filePath);
      cached = state;
    },
  };
};

/**
 * 从磁盘加载发布者信任状态
 * @param baseDir 插件数据根目录
 * @returns 信任状态
 */
export const loadPublisherTrustState = async (
  baseDir: string,
): Promise<PublisherTrustState> => {
  try {
    const raw = await fsp.readFile(
      resolvePublisherTrustPath(baseDir),
      'utf8',
    );
    return parsePublisherTrustState(JSON.parse(raw) as unknown);
  } catch {
    return createEmptyPublisherTrustState();
  }
};

/**
 * 原子写入发布者信任状态
 * @param baseDir 插件数据根目录
 * @param state 信任状态
 */
export const savePublisherTrustState = async (
  baseDir: string,
  state: PublisherTrustState,
): Promise<void> => {
  const filePath = resolvePublisherTrustPath(baseDir);
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await fsp.writeFile(temporaryPath, JSON.stringify(state), 'utf8');
  await fsp.rename(temporaryPath, filePath);
};

