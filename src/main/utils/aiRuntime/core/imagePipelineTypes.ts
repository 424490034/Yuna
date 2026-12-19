/**
 * imagePipelineTypes — 统一图片管线的常量、可选项与结果契约。
 *
 * 口径：
 * - 目标体积 500KB（1568px 降阶后 provider 单图上限不再构成约束）；
 * - 短边下限 200px，退化图等比放大，避免视觉后端按 patch 平铺时 400 拒绝；
 * - 长边上限 1568px（provider 内部视觉处理阈值）；
 * - 质量阶梯 [70,60,50,40] × 尺寸阶梯 [1.0,0.75,0.5,0.35,0.25] 双维收敛。
 */

/** 目标体积（字节）：500KB 激进压缩 */
export const DEFAULT_MAX_BYTES = 500 * 1024;

/** 短边最小值（px）：低于该值的退化图等比放大 */
export const DEFAULT_MIN_DIMENSION = 200;

/** 长边上限（px） */
export const DEFAULT_MAX_WIDTH = 1568;

/** 短边方向上限（px） */
export const DEFAULT_MAX_HEIGHT = 1568;

/** 首轮 JPEG 质量（仅非透明图进入有损路径时使用） */
export const DEFAULT_JPEG_QUALITY = 80;

/** 质量阶梯：更紧的预算走更激进的降质步 */
export const IMAGE_QUALITY_STEPS: readonly number[] = [70, 60, 50, 40];

/** 尺寸阶梯：质量阶梯用尽后逐档缩尺寸 */
export const IMAGE_SCALE_STEPS: readonly number[] = [1.0, 0.75, 0.5, 0.35, 0.25];

/** 尺寸阶梯拒绝编码的最小边（低于此的变体不再产出） */
export const MIN_ENCODED_EDGE = 100;

/** 体积预算下界（字节）：过小预算无实际意义，统一夹紧 */
export const MIN_MAX_BYTES = 1024;

/** 体积预算上界（字节）：防止调用方传入无界值放大重编码开销 */
export const MAX_MAX_BYTES = 20 * 1024 * 1024;

/** 尺寸上限的硬边界（px）：避免无界尺寸参数 */
export const MAX_EDGE_PX = 8192;

/** 不支持 WebP 的模型收到的显式占位文案（图被换成显式文本而非凭空消失） */
export const WEBP_OMISSION_TEXT = '[image omitted: WebP could not be decoded for this model]';

/** 构造 WebP 占位文本块（与占位文案同口径，调用方直接取 text 挂载） */
export function createWebpOmissionText(): string {
  return WEBP_OMISSION_TEXT;
}

/** 头部声明的图片尺寸与格式 */
export interface ImageHeaderDimensions {
  /** 宽度（px） */
  width: number;
  /** 高度（px） */
  height: number;
  /** 规范 MIME 类型 */
  mimeType: string;
}

/** WebP 回退原因：运行环境不支持编码器 / 单次编码失败 */
export type WebpFallbackReason = 'unsupported' | 'encode_failed';

/** WebP 编码能力探测形状（对应 sharp.format.webp 的可输出字段） */
export interface WebpFormatProbe {
  /** 输出能力（buffer/file/stream 任一可用即视为支持） */
  output?: {
    /** 内存缓冲输出 */
    buffer?: boolean;
    /** 文件输出 */
    file?: boolean;
    /** 流输出 */
    stream?: boolean;
  };
}

/** 管线可选项（缺省走默认值；数值一律夹紧到有界区间） */
export interface ImagePipelineOptions {
  /** 长边上限（px；缺省 1568） */
  maxWidth?: number;
  /** 短边方向上限（px；缺省 1568） */
  maxHeight?: number;
  /** 目标体积（字节；缺省 500KB） */
  maxBytes?: number;
  /** 首轮 JPEG 质量（缺省 80） */
  jpegQuality?: number;
  /** 短边最小值（px；缺省 200，退化图放大防 provider 400） */
  minDimension?: number;
  /** 排除 WebP 输出（不支持 WebP 解码的后端置 true） */
  excludeWebP?: boolean;
  /** 保留 EXIF/ICC/XMP 等元数据（缺省 true；关闭可换取更小体积） */
  preserveMetadata?: boolean;
  /** 调用方 MIME 提示（decodeFailed 回退用） */
  sourceMimeType?: string;
}

/** 归一后的生效选项 */
export interface ResolvedImageOptions {
  /** 长边上限（px） */
  maxWidth: number;
  /** 短边方向上限（px） */
  maxHeight: number;
  /** 目标体积（字节） */
  maxBytes: number;
  /** 首轮 JPEG 质量 */
  jpegQuality: number;
  /** 短边最小值（px） */
  minDimension: number;
  /** 排除 WebP 输出 */
  excludeWebP: boolean;
  /** 保留元数据 */
  preserveMetadata: boolean;
  /** 调用方 MIME 提示 */
  sourceMimeType?: string;
}

/** 管线结果（尽力交付契约：decodeFailed=true 时 buffer 为原字节） */
export interface ImagePipelineResult {
  /** 输出字节（解码失败或回退时为原始字节） */
  buffer: Buffer;
  /** 输出 MIME */
  mimeType: string;
  /** 原始宽（不可解析时为 0） */
  originalWidth: number;
  /** 原始高（不可解析时为 0） */
  originalHeight: number;
  /** 输出宽 */
  width: number;
  /** 输出高 */
  height: number;
  /** 是否经过重编码/缩放 */
  wasResized: boolean;
  /** 输入解码失败标记：true 时保留原图原样交付，不静默丢弃 */
  decodeFailed?: boolean;
  /** 输出解码探针结果：true 通过、false 失败并回退原图、缺省未校验 */
  decodeVerified?: boolean;
  /** WebP 回退原因（仅在期望 WebP 但未采用时出现） */
  webpFallback?: WebpFallbackReason;
  /** 面向调用方的回退提示文案 */
  notice?: string;
}

/** 管线可注入依赖（缺省使用真实 sharp 能力探测与解码探针） */
export interface ImagePipelineDeps {
  /** WebP 编码能力探测（缺省读取 sharp.format.webp） */
  webpFormat?: WebpFormatProbe;
  /** 输出解码探针（缺省用 sharp 全量解码校验） */
  isDecodable?: (buffer: Buffer) => Promise<boolean>;
}
