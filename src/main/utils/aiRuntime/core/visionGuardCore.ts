/**
 * 视觉输入守卫
 *
 * 口径：
 * - 模型不支持图片时，图片块从发送内容中剔除，并以固定占位文本告知模型「有图被省略」；
 * - 只声明文本、或端点显式关闭图片输入（`stripImageInput`）时同样视为不支持；
 * - 声明能力与「实际线上是否发送图片」分开判定（部分传输层在服务端解析模型）。
 */

/** 非视觉模型省略图片时的占位文本 */
export const NON_VISION_IMAGE_PLACEHOLDER = '[image omitted: model does not support vision]';

/** 文本块最小形状 */
export interface TextBlockLike {
  /** 块类型 */
  type: 'text';
  /** 正文 */
  text: string;
}

/** 图片块最小形状 */
export interface ImageBlockLike {
  /** 块类型 */
  type: 'image';
  /** 图片载荷 */
  image?: unknown;
}

/** 内容分块结论 */
export interface VisionPartition {
  /** 文本块 */
  textBlocks: TextBlockLike[];
  /** 保留的图片块 */
  imageBlocks: ImageBlockLike[];
  /** 是否有图片被省略 */
  omittedImages: boolean;
}

/**
 * 按模型视觉能力切分内容块
 *
 * @param content 内容块
 * @param supportsImages 是否支持图片
 * @returns 切分结论
 */
export function partitionVisionContent(
  content: readonly (TextBlockLike | ImageBlockLike)[],
  supportsImages: boolean,
): VisionPartition {
  const textBlocks = content.filter((block): block is TextBlockLike => block.type === 'text');
  const imageBlocks = content.filter((block): block is ImageBlockLike => block.type === 'image');
  return {
    textBlocks,
    imageBlocks: supportsImages ? imageBlocks : [],
    omittedImages: !supportsImages && imageBlocks.length > 0,
  };
}

/**
 * 拼接文本与图片省略占位
 *
 * @param text 文本
 * @param omittedImages 是否有图片被省略
 * @returns 拼接结果
 */
export function joinTextWithImagePlaceholder(text: string, omittedImages: boolean): string {
  const parts: string[] = [];
  if (text.length > 0) {
    parts.push(text);
  }
  if (omittedImages) {
    parts.push(NON_VISION_IMAGE_PLACEHOLDER);
  }
  return parts.join('\n');
}

/** 模型视觉描述 */
export interface VisionModelDescriptor {
  /** 声明支持的输入模态 */
  input: readonly string[];
  /** 端点是否强制剥离图片输入 */
  stripImageInput?: boolean;
  /** 传输层标识（`native` 表示服务端解析模型） */
  transport?: string;
  /** API 协议标识 */
  api?: string;
}

/**
 * 判定模型是否支持图片输入（声明 + 端点约束）
 *
 * @param model 模型描述
 * @returns 是否支持
 */
export function isVisionSupported(model: VisionModelDescriptor): boolean {
  if (!model.input.includes('image')) {
    return false;
  }
  return model.stripImageInput !== true;
}

/**
 * 判定传输层是否会在线上发送图片
 *
 * @param model 模型描述
 * @returns 是否发送图片
 */
export function sendsImageInputOnWire(model: VisionModelDescriptor): boolean {
  // info 服务端解析模型的传输层：按声明能力发送
  if (model.transport === 'native') {
    return model.input.includes('image');
  }
  return isVisionSupported(model);
}
