// info 离屏 GIF 版面计算：确定画布尺寸、帧缩放与每帧延迟
// info 所有帧统一缩放到第一帧的尺寸，避免各帧尺寸不一致导致 GIF 画面跳动
import { normalizeDelay } from './messages.js';

/** 最后一帧额外停留（毫秒） */
const FINAL_HOLD_MS = 1000;

/**
 * 校验帧尺寸
 * @param {{width: number, height: number}} frame 帧
 * @returns {{width: number, height: number}} 合法尺寸
 */
export function frameSize(frame) {
  const width = frame && typeof frame.width === 'number' ? Math.floor(frame.width) : 0;
  const height = frame && typeof frame.height === 'number' ? Math.floor(frame.height) : 0;
  if (width <= 0 || height <= 0) {
    throw new Error('GIF 帧缺少合法尺寸');
  }
  return { width, height };
}

/**
 * 计算统一画布尺寸
 * @param {Array<{width: number, height: number}>} frames 帧序列
 * @returns {{width: number, height: number}} 画布尺寸
 */
export function canvasSize(frames) {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error('没有可导出的截图帧');
  }
  return frameSize(frames[0]);
}

/**
 * 计算单帧版面
 * @param {{width: number, height: number}} canvas 画布尺寸
 * @param {{width: number, height: number, delayMs?: number}} frame 帧
 * @param {number} index 帧序号
 * @param {number} count 帧总数
 * @returns {{scale: number, width: number, height: number, delay: number}} 版面
 */
export function frameLayout(canvas, frame, index, count) {
  const size = frameSize(frame);
  const scale = canvas.width / size.width;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error('GIF 帧缺少合法缩放比例');
  }
  const delay = normalizeDelay(frame.delayMs) + (index + 1 === count ? FINAL_HOLD_MS : 0);
  return {
    scale: scale,
    width: size.width,
    height: canvas.height / scale,
    delay: delay,
  };
}
