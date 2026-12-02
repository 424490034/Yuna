/**
 * imageDescriptionSidecarTypes — 图片描述 sidecar 的共享类型
 */

/** 描述生成的入参 */
export interface ImageDescribeInput {
  /** 原始图片路径（仅生成器内部使用，不进入缓存键） */
  filePath?: string;
  /** 原始图片字节 */
  bytes: Buffer;
  /** 规范 MIME */
  mimeType: string;
  /** 像素宽 */
  width: number;
  /** 像素高 */
  height: number;
}

/** 描述生成器（返回空串或 null 视为失败） */
export type ImageDescribeFn = (input: ImageDescribeInput) => Promise<string | null>;

/** sidecar 查询入参 */
export interface ImageDescriptionRequest extends ImageDescribeInput {
  /** 预计算的内容哈希（缺省由字节现算） */
  sha256?: string;
}

/** 描述结果 */
export interface ImageDescriptionResult {
  /** 内容寻址键 */
  key: string;
  /** 描述文本；失败时为 null */
  text: string | null;
  /** 结果来源 */
  outcome: 'described' | 'unavailable';
  /** 是否复用了已有缓存 */
  reused: boolean;
}

/** sidecar 构造选项 */
export interface ImageDescriptionSidecarOptions {
  /** 描述生成器 */
  describe: ImageDescribeFn;
  /** sidecar 根目录（测试可注入临时目录） */
  rootDir?: string;
  /** 单次描述超时 */
  timeoutMs?: number;
  /** 失败重试间隔 */
  retryDelayMs?: number;
  /** 不同内容键的并发生成上限 */
  concurrency?: number;
  /** 内存缓存条目上限 */
  maxMemoryEntries?: number;
}
