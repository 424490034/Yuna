// info 离屏 GIF 编码消息协议：扩展页地址与请求/回执字段
// info 服务工作线程通过该协议驱动离屏文档编码 GIF

/** 离屏文档地址 */
export const OFFSCREEN_PAGE = 'offscreen.html';

/** 编码 GIF 的消息标识 */
export const ENCODE_GIF = 'encode-gif';

/** GIF 媒体类型 */
export const GIF_MIME = 'image/gif';

/** 离屏文档需要 BLOBS 申诉理由 */
export const OFFSCREEN_JUSTIFICATION = 'Compose and encode a GIF from captured screenshot frames';

/**
 * 规范化单帧延迟
 * @param {number} value 原始延迟
 * @returns {number} 合法延迟（毫秒）
 */
export function normalizeDelay(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 800;
}
