/**
 * providerRequestLimitAxesCore — 端点级请求限额兼容轴纯核心
 *
 * 轴（按协议 / 厂商命中，未命中返回空对象，调用方保持既有默认）：图片限额——单图最大边长
 * （max-image-dimension）与单图最大字节（max-image-payload-bytes）；命中且超限时给出「降级」
 * （按边长等比缩放可解）或「拒绝」（字节超限不可解）的判定与用户话术。
 *
 * 数值口径来源：官方接口文档的请求体/图片上限（Anthropic Messages 单图 5MB、长边超 8000px
 * 拒绝；Gemini 内联请求总字节 20MB 且无独立像素上限）。未登记协议/厂商不产生任何覆盖。
 */

/** 图片限额兼容轴（未命中的字段缺省，表示不施加限制） */
export interface ImageLimitAxes {
  /** 单图最大边长（像素，长边） */
  maxImageDimension?: number;
  /** 单图最大字节（编码后字节数） */
  maxImagePayloadBytes?: number;
}

/** 限额解析身份（协议优先，厂商兜底） */
export interface ProviderLimitIdentity {
  apiProtocol?: string;
  vendorId?: string;
  modelId?: string;
}

/** 图片准入判定结果 */
export type ImageAdmission =
  | { action: 'accept' }
  | { action: 'downscale'; targetDimension: number; message: string }
  | { action: 'reject'; reason: 'dimension' | 'payload'; message: string };

/** 待判定图片的实测尺寸与字节数 */
export interface ImageProbe {
  width: number;
  height: number;
  bytes: number;
}

/**
 * 协议级图片限额表：仅登记有明确文档上限的协议，其余不限制。
 * anthropic-messages：单图 5MB、长边 8000px；
 * google-gemini：内联请求总字节 20MB，无独立像素上限。
 */
const PROTOCOL_IMAGE_LIMITS: Readonly<Record<string, ImageLimitAxes>> = {
  'anthropic-messages': { maxImageDimension: 8000, maxImagePayloadBytes: 5_000_000 },
  'google-gemini': { maxImagePayloadBytes: 20_000_000 },
};

/** 厂商兜底图片限额（协议缺省时按厂商推断） */
const VENDOR_IMAGE_LIMITS: Readonly<Record<string, ImageLimitAxes>> = {
  anthropic: { maxImageDimension: 8000, maxImagePayloadBytes: 5_000_000 },
  google: { maxImagePayloadBytes: 20_000_000 },
};

/**
 * 解析图片限额兼容轴
 *
 * @param identity 请求身份（协议 / 厂商）
 * @returns 命中的限额字段；未命中返回空对象（调用方不应施加任何限制）
 */
export function resolveImageLimitAxes(identity: ProviderLimitIdentity): ImageLimitAxes {
  const byProtocol = identity.apiProtocol ? PROTOCOL_IMAGE_LIMITS[identity.apiProtocol] : undefined;
  if (byProtocol) return byProtocol;
  const byVendor = identity.vendorId ? VENDOR_IMAGE_LIMITS[identity.vendorId] : undefined;
  return byVendor ?? {};
}

/**
 * 按限额轴判定单图准入
 *
 * 字节超限无法通过缩放保证解决（编码后体积还受内容影响），直接拒绝；
 * 边长超限可等比缩放解决，返回降级目标边长与话术。
 *
 * @param probe 图片实测尺寸与字节数
 * @param axes 限额轴（缺省字段表示该维不限制）
 * @returns 准入判定（accept / downscale / reject）
 */
export function resolveImageAdmission(probe: ImageProbe, axes: ImageLimitAxes): ImageAdmission {
  const payloadLimit = axes.maxImagePayloadBytes;
  if (payloadLimit !== undefined && probe.bytes > payloadLimit) {
    return {
      action: 'reject',
      reason: 'payload',
      message:
        `图片体积 ${(probe.bytes / 1024 / 1024).toFixed(2)}MB 超过当前模型上限 ` +
        `${(payloadLimit / 1024 / 1024).toFixed(2)}MB，无法通过缩放保证达标，请压缩或改用更小的图片后重试。`,
    };
  }
  const dimensionLimit = axes.maxImageDimension;
  const longSide = Math.max(probe.width, probe.height);
  if (dimensionLimit !== undefined && longSide > dimensionLimit) {
    return {
      action: 'downscale',
      targetDimension: dimensionLimit,
      message:
        `图片长边 ${longSide}px 超过当前模型上限 ${dimensionLimit}px，已按比例缩放至 ${dimensionLimit}px 后发送。`,
    };
  }
  return { action: 'accept' };
}
