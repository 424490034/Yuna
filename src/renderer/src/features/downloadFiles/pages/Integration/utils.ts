import type { BridgeBrowser, PairPhase } from '../../../../../../main/utils/downloadBridge/types';

/**
 * 浏览器展示名称
 * @param browser 浏览器类型
 * @returns 展示名称
 */
export const browserLabel = (browser: BridgeBrowser): string => {
  if (browser === 'firefox') {
    return 'Firefox';
  }
  return browser === 'edge' ? 'Edge' : 'Chrome / Chromium';
};

/**
 * 配对阶段展示文本
 * @param phase 配对阶段
 * @returns 展示文本
 */
export const pairPhaseText = (phase: PairPhase): string => {
  switch (phase) {
    case 'pending':
      return '等待扩展输入配对码';
    case 'awaiting-confirmation':
      return '等待应用确认';
    case 'approved':
      return '已批准';
    case 'denied':
      return '已拒绝';
    case 'expired':
      return '已过期';
    case 'failed':
      return '已失败';
    default:
      return '未知状态';
  }
};

/**
 * 格式化时间
 * @param timestamp 时间戳
 * @returns 本地时间文本
 */
export const formatTime = (timestamp: number): string =>
  new Date(timestamp).toLocaleString();

/**
 * 计算剩余秒数
 * @param expiresAt 过期时间
 * @param now 当前时间
 * @returns 剩余秒数
 */
export const remainingSeconds = (expiresAt: number, now = Date.now()): number =>
  Math.max(0, Math.ceil((expiresAt - now) / 1000));
